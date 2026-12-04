// Trạng thái "Deployed" theo thứ tự ưu tiên (ROADMAP 2.3).
export function isDeployed(opts: {
  override: boolean | null
  hasGscData: boolean
  lastUptimeOk: boolean | null
}): boolean {
  if (opts.override === true) return true
  if (opts.override === false) return false
  if (opts.hasGscData) return true
  return opts.lastUptimeOk === true
}
