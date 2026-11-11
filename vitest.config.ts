import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['tests/**/*.test.{ts,tsx}'],
    environment: 'node',
    // 默认的 forks 池要用 child_process + IPC 管道，在受限沙箱里会 EPERM。
    // threads 池走 worker_threads，不依赖命名管道，跨平台也更省内存。
    pool: 'threads',
  },
})
