import { cache } from 'react'
import { createClient, supabaseConfigured } from '../supabase/server'
import { createMemoryRepo } from './memory'
import { createSupabaseRepo } from './supabase'
import type { Repo } from './types'

/** Một Repo cho mỗi request. Chưa cấu hình Supabase → dùng bộ nhớ (chỉ ngoài production). */
export const getRepo = cache(async (): Promise<Repo> => {
  if (supabaseConfigured()) return createSupabaseRepo(await createClient())
  if (process.env.APP_ENV === 'production') {
    throw new Error('Production bắt buộc cấu hình Supabase (MemoryRepo bị chặn).')
  }
  return createMemoryRepo()
})
