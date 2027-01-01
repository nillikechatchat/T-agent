import { randomUUID } from 'node:crypto'
import { db } from '@/lib/db'

export type InvoiceStatus = 'pending' | 'issued' | 'rejected'
export type InvoiceTitleType = 'personal' | 'company'

export interface InvoiceRequest {
  id: string
  userId: string
  paymentId: string
  tradeNo: string
  provider: string
  planId: string
  amount: number
  titleType: InvoiceTitleType
  title: string
  taxNo?: string
  email: string
  status: InvoiceStatus
  note?: string
  createdAt: string
  updatedAt: string
  issuedAt?: string
}

export interface InvoiceFilter {
  userId?: string
  status?: string
}

function invoiceKey(id: string): string {
  return `invoice:${id}`
}

function parseInvoice(value: string): InvoiceRequest | null {
  try {
    const parsed = JSON.parse(value) as Partial<InvoiceRequest>
    if (!parsed?.id || !parsed.userId || !parsed.paymentId || !parsed.title || !parsed.email) return null
    if (parsed.status !== 'pending' && parsed.status !== 'issued' && parsed.status !== 'rejected') return null
    if (parsed.titleType !== 'personal' && parsed.titleType !== 'company') return null
    return {
      id: parsed.id,
      userId: parsed.userId,
      paymentId: parsed.paymentId,
      tradeNo: parsed.tradeNo || '',
      provider: parsed.provider || '',
      planId: parsed.planId || '',
      amount: Number(parsed.amount || 0),
      titleType: parsed.titleType,
      title: parsed.title,
      taxNo: typeof parsed.taxNo === 'string' ? parsed.taxNo : undefined,
      email: parsed.email,
      status: parsed.status,
      note: typeof parsed.note === 'string' ? parsed.note : undefined,
      createdAt: parsed.createdAt || new Date().toISOString(),
      updatedAt: parsed.updatedAt || parsed.createdAt || new Date().toISOString(),
      issuedAt: typeof parsed.issuedAt === 'string' ? parsed.issuedAt : undefined,
    }
  } catch {
    return null
  }
}

export async function listInvoiceRequests(
  limit = 100,
  filter: InvoiceFilter = {}
): Promise<InvoiceRequest[]> {
  const rows = await db.setting.findMany({
    where: { category: 'invoice' },
    orderBy: { updatedAt: 'desc' },
    take: Math.min(2000, Math.max(50, Math.trunc(limit) * 5)),
  })
  const invoices: InvoiceRequest[] = []
  for (const row of rows) {
    const parsed = parseInvoice(row.value)
    if (!parsed) continue
    if (filter.userId && parsed.userId !== filter.userId) continue
    if (filter.status && parsed.status !== filter.status) continue
    invoices.push(parsed)
    if (invoices.length >= Math.max(1, Math.trunc(limit))) break
  }
  return invoices
}

export async function createInvoiceRequest(input: {
  userId: string
  paymentId: string
  tradeNo: string
  provider: string
  planId: string
  amount: number
  titleType: InvoiceTitleType
  title: string
  taxNo?: string
  email: string
}): Promise<{ ok: true; invoice: InvoiceRequest } | { ok: false; reason: 'duplicate'; existing: InvoiceRequest }> {
  const existing = await listInvoiceRequests(500, { userId: input.userId })
  const duplicate = existing.find(
    (item) => item.paymentId === input.paymentId && item.status !== 'rejected'
  )
  if (duplicate) return { ok: false, reason: 'duplicate', existing: duplicate }

  const now = new Date().toISOString()
  const id = randomUUID()
  const invoice: InvoiceRequest = {
    id,
    userId: input.userId,
    paymentId: input.paymentId,
    tradeNo: input.tradeNo,
    provider: input.provider,
    planId: input.planId,
    amount: Number(input.amount.toFixed(2)),
    titleType: input.titleType,
    title: input.title.trim(),
    taxNo: input.taxNo?.trim() || undefined,
    email: input.email.trim(),
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  }
  await db.setting.upsert({
    where: { key: invoiceKey(id) },
    create: {
      key: invoiceKey(id),
      value: JSON.stringify(invoice),
      category: 'invoice',
      secret: false,
    },
    update: { value: JSON.stringify(invoice) },
  })
  return { ok: true, invoice }
}

export async function updateInvoiceRequestStatus(
  id: string,
  status: InvoiceStatus,
  note?: string
): Promise<InvoiceRequest | null> {
  const row = await db.setting.findUnique({ where: { key: invoiceKey(id) } })
  if (!row) return null
  const existing = parseInvoice(row.value)
  if (!existing) return null
  const now = new Date().toISOString()
  const updated: InvoiceRequest = {
    ...existing,
    status,
    note: note?.trim() || existing.note,
    updatedAt: now,
    issuedAt: status === 'issued' ? (existing.issuedAt || now) : existing.issuedAt,
  }
  await db.setting.update({
    where: { key: invoiceKey(id) },
    data: { value: JSON.stringify(updated) },
  })
  return updated
}
