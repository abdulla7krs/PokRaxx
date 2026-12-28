/** Scheduled jobs: a script that the dashboard starts by itself at a set time. */
export interface CronJobConfig {
  id: string;
  name: string;
  description?: string;
  scriptType: 'node' | 'python' | 'shell' | 'dotnet'; // dotnet only in jobs saved by an old version
  scriptMode: 'file' | 'inline';
  scriptPath: string;
  inlineScript?: string;
  cronExpression: string;
  args?: string[];
  env?: Record<string, string>;
  cwd?: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}
/** One time it ran. Without took it is still running; from = where its lines begin in the log file. */
export interface CronJobRun { at: number; by: 'time' | 'hand'; from: number; took?: number; code?: number | null; stopped?: boolean; error?: string }
export interface CronJobStatus { config: CronJobConfig; isRunning: boolean; runs: CronJobRun[]; nextExecution?: string }
