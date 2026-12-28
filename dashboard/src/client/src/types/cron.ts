export interface CronJobConfig {
  id: string; name: string; description?: string; scriptType: 'node' | 'python' | 'shell' | 'dotnet'; scriptMode: 'file' | 'inline'; scriptPath: string; inlineScript?: string;
  cronExpression: string; args?: string[]; env?: Record<string, string>; cwd?: string; enabled: boolean; createdAt: string; updatedAt: string;
}
export interface CronJobRun { at: number; by: 'time' | 'hand'; took?: number; code?: number | null; stopped?: boolean; error?: string }
export interface CronJobStatus { config: CronJobConfig; isRunning: boolean; runs: CronJobRun[]; nextExecution?: string }
