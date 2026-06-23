// ====================================================
// 分页工具
// 统一分页参数解析和响应格式
// ====================================================

import { NextRequest, NextResponse } from 'next/server'

// 分页参数
export interface PaginationParams {
  page: number    // 页码（从 1 开始）
  pageSize: number // 每页条数
  skip: number    // Prisma skip 值
  take: number    // Prisma take 值
}

// 分页响应
export interface PaginatedResponse<T> {
  data: T[]
  pagination: {
    page: number
    pageSize: number
    total: number
    totalPages: number
    hasNext: boolean
    hasPrev: boolean
  }
}

// 默认值
const DEFAULT_PAGE = 1
const DEFAULT_PAGE_SIZE = 20
const MAX_PAGE_SIZE = 100

/**
 * 从请求中解析分页参数
 * 支持 query 参数：page, pageSize（或 limit/offset 风格）
 */
export function parsePagination(req: NextRequest): PaginationParams {
  const url = new URL(req.url)
  const pageStr = url.searchParams.get('page') || url.searchParams.get('p')
  const pageSizeStr = url.searchParams.get('pageSize') || url.searchParams.get('limit')

  let page = pageStr ? parseInt(pageStr, 10) : DEFAULT_PAGE
  let pageSize = pageSizeStr ? parseInt(pageSizeStr, 10) : DEFAULT_PAGE_SIZE

  // 校验和约束
  if (isNaN(page) || page < 1) page = DEFAULT_PAGE
  if (isNaN(pageSize) || pageSize < 1) pageSize = DEFAULT_PAGE_SIZE
  if (pageSize > MAX_PAGE_SIZE) pageSize = MAX_PAGE_SIZE

  return {
    page,
    pageSize,
    skip: (page - 1) * pageSize,
    take: pageSize,
  }
}

/**
 * 构建分页响应
 */
export function buildPaginatedResponse<T>(
  data: T[],
  total: number,
  params: PaginationParams
): PaginatedResponse<T> {
  const totalPages = Math.ceil(total / params.pageSize)
  return {
    data,
    pagination: {
      page: params.page,
      pageSize: params.pageSize,
      total,
      totalPages,
      hasNext: params.page < totalPages,
      hasPrev: params.page > 1,
    },
  }
}

/**
 * 分页查询包装器
 * 自动解析分页参数，执行查询，返回分页响应
 */
export async function paginatedQuery<T>(
  req: NextRequest,
  queryFn: (params: PaginationParams) => Promise<{ data: T[]; total: number }>
): Promise<NextResponse> {
  const params = parsePagination(req)
  try {
    const { data, total } = await queryFn(params)
    return NextResponse.json(buildPaginatedResponse(data, total, params))
  } catch (e) {
    return NextResponse.json(
      { error: '查询失败', detail: (e as Error).message },
      { status: 500 }
    )
  }
}
