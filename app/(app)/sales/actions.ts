"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { jstDateWithTimeOf } from "@/lib/date";
import { sanitizeDigits } from "@/lib/format";
import { joinVisitCategories } from "@/lib/categories";
import { checkTechnicalSale } from "@/lib/technicalSale";

// 全角数字・カンマ等が混ざっていても金額として読み取る（空欄はundefined）
const amountOf = (s?: string) => {
  const digits = sanitizeDigits(s ?? "");
  return digits ? Number(digits) : undefined;
};

const schema = z.object({
  storeId: z.string().min(1),
  date: z.string().min(1),
  customerId: z.string().min(1).optional(),
  newCustomerName: z.string().trim().min(1).optional(),
  newCustomerKana: z.string().trim().optional(),
  newCustomerGender: z.enum(["male", "female", "other"]).optional(),
  couponName: z.string().trim().optional(),
  couponAmount: z.string().optional(),
  menuName: z.string().trim().optional(),
  menuAmount: z.string().optional(),
  amount: z.string().optional(),
  category: z.string().trim().optional(),
  pointAmount: z.string().optional(),
  productName: z.string().trim().optional(),
  productAmount: z.string().optional(),
  paymentMethod: z.enum(["cash", "credit"]),
  memo: z.string().trim().optional(),
});

export async function createVisit(formData: FormData) {
  const session = await requireSession();
  if (!session) return { ok: false as const, error: "ログインが必要です。" };

  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { ok: false as const, error: "入力内容をご確認ください。" };
  }
  const data = parsed.data;

  const productName = data.productName || undefined;
  const productAmount = amountOf(data.productAmount);
  if (productName && !productAmount) return { ok: false as const, error: "店販の金額を入力してください。" };
  if (!productName && productAmount) return { ok: false as const, error: "店販の商品メニューを入力してください。" };
  if (productAmount !== undefined && (!Number.isInteger(productAmount) || productAmount <= 0)) {
    return { ok: false as const, error: "店販の金額をご確認ください。" };
  }

  // 技術売上合計はフォームの自動計算値をそのまま使う（クーポン・メニューを使わず直接入力された場合もこれが正になる）
  const amountRaw = amountOf(data.amount) ?? 0;

  // クーポン・メニュー個別の金額欄は「技術売上合計」を自動計算するための補助で、保存されるのは
  // 名前と技術売上合計だけ。名前と金額の組み合わせでは弾かず、合計金額の有無だけで判定する。
  const couponName = data.couponName || undefined;
  const menuName = data.menuName || undefined;

  const combinedMenuName = [couponName, menuName].filter(Boolean).join("／");

  const pointAmount = amountOf(data.pointAmount);
  if (pointAmount !== undefined && (!Number.isInteger(pointAmount) || pointAmount <= 0)) {
    return { ok: false as const, error: "ポイント売上の金額をご確認ください。" };
  }

  // 技術売上＝ポイント以外の金額＋ポイント。全額ポイント払い（ポイント以外0円）も保存できる。
  const technical = checkTechnicalSale({ menuName: combinedMenuName, amount: amountRaw, pointAmount });
  if (!technical.ok) {
    return { ok: false as const, error: technical.error === "missingMenu" ? "クーポンまたはメニューの名前を入力してください。" : "技術売上またはポイントの金額をご確認ください。" };
  }
  // 施術（技術売上）と店販は、どちらか一方だけでも登録できる（店販だけで来店するお客様もいるため）
  if (!technical.hasTechnical && !productName) {
    return { ok: false as const, error: "施術メニューまたは店販の商品を入力してください。" };
  }
  const amount = technical.amount;

  // オーナー以外は自店舗にロック（クライアント側の値を信用しない）
  const storeId = session.role === "OWNER" ? data.storeId : session.storeId!;

  // 担当スタッフは選択させず、ログイン中の本人を自動的に記録する
  const staffId = session.staffId!;

  let customerId = data.customerId;
  if (!customerId && data.newCustomerName) {
    const created = await prisma.customer.create({
      data: { storeId, name: data.newCustomerName, kana: data.newCustomerKana || undefined, gender: data.newCustomerGender, tier: "一般会員" },
    });
    customerId = created.id;
  }
  if (!customerId) return { ok: false as const, error: "お客様を選択するか、新規のお客様名を入力してください。" };

  const customer = await prisma.customer.findFirst({ where: { id: customerId, storeId, active: true } });
  if (!customer) return { ok: false as const, error: "お客様が選択した店舗と一致しないか、統合・非表示になっています。お客様を選び直してください。" };

  if (!/^\d{4}-\d{2}-\d{2}$/.test(data.date)) return { ok: false as const, error: "日付をご確認ください。" };
  const date = jstDateWithTimeOf(data.date, new Date());

  await prisma.visit.create({
    data: {
      storeId,
      staffId,
      customerId: customer.id,
      date,
      menuName: combinedMenuName,
      amount,
      category: joinVisitCategories([data.category ?? ""]) || undefined,
      pointAmount,
      productName,
      productAmount,
      paymentMethod: data.paymentMethod,
      memo: data.memo || undefined,
    },
  });

  revalidatePath("/sales");
  revalidatePath("/dashboard");
  revalidatePath("/karte");
  revalidatePath("/analytics");
  return { ok: true as const };
}

const updateSchema = z.object({
  visitId: z.string().min(1),
  date: z.string().min(1),
  menuName: z.string().trim().optional(),
  amount: z.string().optional(),
  category: z.string().trim().optional(),
  pointAmount: z.string().optional(),
  productName: z.string().trim().optional(),
  productAmount: z.string().optional(),
  paymentMethod: z.enum(["cash", "credit"]),
  memo: z.string().trim().optional(),
});

async function canManageVisit(storeId: string) {
  const session = await requireSession();
  if (!session) return null;
  if (session.role !== "OWNER" && session.storeId !== storeId) return null;
  return session;
}

export async function updateVisit(formData: FormData) {
  const parsed = updateSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false as const, error: "入力内容をご確認ください。" };
  const data = parsed.data;

  const productName = data.productName || undefined;
  const productAmount = amountOf(data.productAmount);
  if (productName && !productAmount) return { ok: false as const, error: "店販の金額を入力してください。" };
  if (!productName && productAmount) return { ok: false as const, error: "店販の商品メニューを入力してください。" };
  if (productAmount !== undefined && (!Number.isInteger(productAmount) || productAmount <= 0)) {
    return { ok: false as const, error: "店販の金額をご確認ください。" };
  }

  const pointAmount = amountOf(data.pointAmount);
  if (pointAmount !== undefined && (!Number.isInteger(pointAmount) || pointAmount <= 0)) {
    return { ok: false as const, error: "ポイント売上の金額をご確認ください。" };
  }

  const menuName = data.menuName || undefined;
  const amountRaw = amountOf(data.amount) ?? 0;

  // 技術売上＝ポイント以外の金額＋ポイント。全額ポイント払い（ポイント以外0円）も保存できる。
  const technical = checkTechnicalSale({ menuName: menuName ?? "", amount: amountRaw, pointAmount });
  if (!technical.ok) {
    return { ok: false as const, error: technical.error === "missingMenu" ? "施術メニューを入力してください。" : "技術売上またはポイントの金額をご確認ください。" };
  }
  // 施術（技術売上）と店販は、どちらか一方だけでも登録できる（店販だけで来店するお客様もいるため）
  if (!technical.hasTechnical && !productName) {
    return { ok: false as const, error: "施術メニューまたは店販の商品を入力してください。" };
  }
  const amount = technical.amount;

  const visit = await prisma.visit.findUnique({ where: { id: data.visitId } });
  if (!visit) return { ok: false as const, error: "見つかりません。" };

  const session = await canManageVisit(visit.storeId);
  if (!session) return { ok: false as const, error: "権限がありません。" };

  if (!/^\d{4}-\d{2}-\d{2}$/.test(data.date)) return { ok: false as const, error: "日付をご確認ください。" };
  const date = jstDateWithTimeOf(data.date, visit.date);

  await prisma.visit.update({
    where: { id: data.visitId },
    data: {
      date,
      menuName: menuName ?? "",
      amount,
      category: joinVisitCategories([data.category ?? ""]) || null,
      pointAmount: pointAmount ?? null,
      productName: productName ?? null,
      productAmount: productAmount ?? null,
      paymentMethod: data.paymentMethod,
      memo: data.memo || null,
    },
  });

  revalidatePath("/sales");
  revalidatePath("/dashboard");
  revalidatePath("/karte");
  revalidatePath("/analytics");
  return { ok: true as const };
}

export async function deleteVisit(visitId: string) {
  const visit = await prisma.visit.findUnique({ where: { id: visitId } });
  if (!visit) return { ok: false as const, error: "見つかりません。" };

  const session = await canManageVisit(visit.storeId);
  if (!session) return { ok: false as const, error: "権限がありません。" };

  await prisma.visit.delete({ where: { id: visitId } });

  revalidatePath("/sales");
  revalidatePath("/dashboard");
  revalidatePath("/karte");
  revalidatePath("/analytics");
  return { ok: true as const };
}
