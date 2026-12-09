'use client'

import { useTranslations } from 'use-intl'

import * as React from "react"

import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table"

// Re-export standard table parts for convenience
export {
  Table,
  TableHeader as TableHead,
  TableBody,
  TableRow as Tr,
  TableHead as Th,
  TableCell as Td,
}

/** Two-line cell: bold title + optional subtitle */
export function TitleCell({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div>
      <p className="font-medium text-foreground">{title}</p>
      {subtitle && <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>}
    </div>
  )
}

/** Full-width empty-state row */
export function EmptyRow({ colSpan, message }: { colSpan: number; message: string }) {
  return (
    <tr>
      <td colSpan={colSpan} className="px-4 py-16 text-center text-sm text-muted-foreground">
        {message}
      </td>
    </tr>
  )
}

/** Joined button-group pagination */
interface PaginationProps {
  total: number
  page: number
  pageSize: number
  onPage: (p: number) => void
  /** With these, a "Rows per page" picker sits next to the page buttons. */
  pageSizes?: number[]
  onPageSize?: (size: number) => void
}

export function Pagination({ total, page, pageSize, onPage, pageSizes, onPageSize }: PaginationProps) {
  const tc = useTranslations('common');
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1
  const to = Math.min(page * pageSize, total)

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 mt-4 pt-4">
      <p className="text-sm text-muted-foreground">
        {total === 0 ? tc('noResults') : tc('showingRange', { from, to, total })}
      </p>
      <div className="flex flex-wrap items-center gap-3">
      {pageSizes && onPageSize && (
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          {tc('rowsPerPage')}
          <Select value={String(pageSize)} onValueChange={(v) => v && onPageSize(Number(v))}>
            <SelectTrigger size="sm" className="h-8 w-20" aria-label={tc('rowsPerPage')} data-testid="rows-per-page">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {pageSizes.map((n) => <SelectItem key={n} value={String(n)}>{n}</SelectItem>)}
            </SelectContent>
          </Select>
        </label>
      )}
      <div className="flex items-center rounded-md border border-border overflow-hidden">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => onPage(page - 1)}
          disabled={page <= 1}
          className="rounded-none border-r border-border h-8 px-3 text-foreground hover:bg-muted disabled:text-muted-foreground disabled:opacity-40"
        >
          {tc('previous')}
        </Button>
        <span className="h-8 px-3 flex items-center text-sm text-muted-foreground border-r border-border">
          {page} / {totalPages}
        </span>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => onPage(page + 1)}
          disabled={page >= totalPages}
          className="rounded-none h-8 px-3 text-foreground hover:bg-muted disabled:text-muted-foreground disabled:opacity-40"
        >
          {tc('next')}
        </Button>
      </div>
      </div>
    </div>
  )
}
