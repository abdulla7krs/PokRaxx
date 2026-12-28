export interface RemoteConnection { id: string; name: string; host: string; port: number; username: string; connected: boolean; isPM2Installed?: boolean; useSudo?: boolean }
export interface SystemInfo { hostname: string; cpus: number; cpu: number | null; memory: { total: number; free: number; used: number }; uptime: number }
