import { Client, ClientChannel } from 'ssh2';
import { EventEmitter } from 'events';
import { configPath } from './config-dir';

/**
 * Interface for remote server connection configuration
 */
export interface RemoteConnectionConfig {
  host: string;
  port: number;
  username: string;
  password?: string;
  privateKey?: string;
  passphrase?: string;
  name?: string;  // A friendly name for the connection
  useSudo?: boolean; // Whether to use sudo for privileged commands
  hostKey?: string; // fingerprint of the server as it answered the first time; another one later is not trusted
}

/**
 * Type for remote command execution results
 */
export interface CommandResult {
  stdout: string;
  stderr: string;
  code: number | null;
}

export interface RemoteCommandOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  maxOutputBytes?: number;
  logCommand?: boolean;
}

// Quote one POSIX shell argument, including when an invocation runs inside bash -c.
const shellArgument = (value: string): string => "'" + value.replace(/'/g, "'\\''") + "'";

// why it did not work, in words that say what to do
const plainly = (e: Error, c: RemoteConnectionConfig): Error => {
  const m = `${(e as any).code || ''} ${e.message}`;
  const said = /authentication methods failed/i.test(m) ? (c.privateKey ? 'السيرفر ما قبل المفتاح. تأكد إنه مضاف هناك وإن اسم المستخدم صح.' : 'كلمة السر أو اسم المستخدم غلط.')
    : /privateKey|key format|passphrase|integrity check/i.test(m) ? 'المفتاح ما ينقرأ: يا إنه ناقص، يا كلمة سره غلط.'
    : /ECONNREFUSED|ECONNRESET/.test(m) ? `العنوان يرد، بس SSH مو شغّال على المنفذ ${c.port || 22}.`
    : /ENOTFOUND|EAI_AGAIN/.test(m) ? 'ما لقيت هذا العنوان. تأكد إنه مكتوب صح.'
    : /ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|timed out/i.test(m) ? 'السيرفر ما رد. تأكد إنه شغّال وإن العنوان صح.' : '';
  return said ? new Error(said) : e;
};

type PM2Invocation = (command: (binary: string) => string) => string;

/**
 * Class to manage SSH connections to remote servers
 */
export class RemoteConnection extends EventEmitter {
  private client: Client;
  private config: RemoteConnectionConfig;
  private _isConnected = false;
  public isPM2Installed = false;
  
  // Public properties for connection info
  public name: string;
  public host: string;
  public port: number;
  public username: string;
  
  // Method to get the full config for use by connection manager
  getFullConfig(): RemoteConnectionConfig {
    return this.config;
  }

  constructor(config: RemoteConnectionConfig) {
    super();
    this.client = new Client();
    this.config = config;
    
    // Initialize public properties
    this.name = config.name || config.host;
    this.host = config.host;
    this.port = config.port || 22;
    this.username = config.username;
  }
  
  /**
   * Check if the connection is active
   */
  isConnected(): boolean {
    return this._isConnected;
  }
  /**
   * Connect to the remote server
   */  async connect(): Promise<void> {
    if (this._isConnected) {
      return Promise.resolve();
    }

    return new Promise((resolve, reject) => {
      let otherServer = false; this.client.removeAllListeners(); // a second try starts clean
      this.client.on('ready', () => {
        this._isConnected = true;
        console.log(`Successfully connected to ${this.config.host}`);
        this.emit('connected');
        resolve();
      });

      this.client.on('error', (err) => {
        this._isConnected = false;
        console.error(`SSH connection error for ${this.config.host}:`, err.message);
        reject(otherServer ? new Error('هذا مو نفس السيرفر اللي دخلته أول مرة (مفتاحه تغيّر). إذا أنت اللي أعدت تركيبه، افتح «تعديل» واحفظ عشان يتعرف عليه من جديد.') : plainly(err, this.config));
      });

      const over = () => { const was = this._isConnected; this._isConnected = false; if (was) { console.log(`Disconnected from ${this.config.host}`); this.emit('disconnected'); } };
      this.client.on('end', over); this.client.on('close', over); // a line that is cut only closes, without a goodbye

      // Attempt connection with the provided configuration
      const connectionConfig: any = {
        host: this.config.host,
        port: this.config.port || 22,
        username: this.config.username,
        // Add reasonable timeouts optimized for VPN/remote scenarios
        readyTimeout: 20000,       // 20 seconds to establish connection (was 10s)
        keepaliveInterval: 10000,   // Send keepalive every 10 seconds (was 30s) for aggressive firewalls
        hostHash: 'sha256',
        hostVerifier: (key: string) => {
          if (!this.config.hostKey) { this.config.hostKey = key; this.emit('hostkey'); }
          otherServer = this.config.hostKey !== key; return !otherServer; // before any password is sent
        }
      };

      // Debug output
      console.log(`Connecting to ${this.config.host}:${this.config.port} as ${this.config.username}`);
      console.log(`Authentication methods available: ${this.config.password ? 'Password' : 'No password'}, ${this.config.privateKey ? 'Private key' : 'No private key'}`);
      
      // Add authentication method
      if (this.config.privateKey) {
        connectionConfig.privateKey = this.config.privateKey;
        if (this.config.passphrase) {
          connectionConfig.passphrase = this.config.passphrase;
        }
      } else if (this.config.password) {
        connectionConfig.password = this.config.password;
      } else {
        console.error('No authentication method provided for', this.config.host);
        return reject(new Error('No authentication method provided'));
      }

      try { this.client.connect(connectionConfig); } catch (e) { reject(plainly(e as Error, this.config)); } // a key that cannot be read
    });
  }

  /**
   * Disconnect from the remote server
   */
  disconnect(): Promise<void> {
    return new Promise((resolve) => {
      if (!this._isConnected) {
        resolve();
        return;
      }

      const done = () => { clearTimeout(late); this._isConnected = false; resolve(); }, late = setTimeout(() => { this.client.destroy(); done(); }, 3000); // a dead line never says goodbye
      this.client.once('end', done); this.client.once('close', done);

      this.client.end();
    });
  }  /**
   * Execute a command on the remote server
   * @param command The command to execute
   * @param forceSudo Whether to force using sudo for this specific command
   */
  async executeCommand(command: string, forceSudo?: boolean, options: RemoteCommandOptions = {}): Promise<CommandResult> {
    if (options.signal?.aborted) throw new Error('Remote command cancelled');
    // Connect if not already connected
    if (!this._isConnected) {
      await this.connect();
    }

    // Apply sudo if configured or explicitly requested for this command
    const useElevatedPrivileges = forceSudo || this.config.useSudo;
    // Use sudo -S so sudo reads the password from stdin instead of piping it in the shell command
    const finalCommand = !useElevatedPrivileges ? command : this.config.password ? `sudo -S ${command}` : `sudo -n ${command}`; // with a key there is no password to give: sudo has to allow it

    if (options.logCommand !== false) console.log(`Executing command: ${useElevatedPrivileges ? '[sudo] ' : ''}${command}`);

    return new Promise((resolve, reject) => {
      let activeChannel: ClientChannel | undefined;
      let settled = false;
      let outputBytes = 0;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const finish = (error?: Error, result?: CommandResult) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        options.signal?.removeEventListener('abort', cancel);
        if (error) {
          activeChannel?.close();
          reject(error);
        } else resolve(result!);
      };
      const cancel = () => finish(new Error('Remote command cancelled'));
      options.signal?.addEventListener('abort', cancel, { once: true });
      if (options.signal?.aborted) { cancel(); return; }
      if (options.timeoutMs) timer = setTimeout(() => finish(new Error('Remote command timed out')), options.timeoutMs);
      this.client.exec(finalCommand, (err, channel) => {
        if (settled) { channel?.close(); return; }
        if (err) {
          if (options.logCommand !== false) console.error('Error executing command:', err);
          finish(err);
          return;
        }
        activeChannel = channel;

        // Write password to sudo's stdin, then close stdin
        if (useElevatedPrivileges && this.config.password) {
          channel.stdin.write(this.config.password + '\n');
          channel.stdin.end();
        }

        const stdout: Buffer[] = [];
        const stderr: Buffer[] = [];
        let exitCode: number | null = null;

        channel.on('data', (data: Buffer) => {
          if (settled) return;
          outputBytes += data.length;
          if (options.maxOutputBytes && outputBytes > options.maxOutputBytes) {
            finish(new Error('Remote command output exceeded the limit'));
            return;
          }
          stdout.push(Buffer.from(data));
        });

        channel.stderr.on('data', (data: Buffer) => {
          if (settled) return;
          outputBytes += data.length;
          if (options.maxOutputBytes && outputBytes > options.maxOutputBytes) {
            finish(new Error('Remote command output exceeded the limit'));
            return;
          }
          stderr.push(Buffer.from(data));
        });

        channel.on('exit', (code) => {
          exitCode = code;
        });

        channel.on('close', () => {
          finish(undefined, {
            stdout: Buffer.concat(stdout).toString('utf8'),
            stderr: Buffer.concat(stderr).toString('utf8'),
            code: exitCode
          });
        });

        channel.on('error', (err) => {
          if (options.logCommand !== false) console.error('Channel error:', err);
          finish(err);
        });
      });
    });
  }

  /**
   * Stream a remote file directly into an HTTP response without buffering.
   *
   * Strategy (tried in order):
   *   1. SFTP createReadStream  — best; handles large files, uses file-transfer protocol
   *   2. exec `cat <file>`      — current SSH user, direct pipe to response
   *   3. exec `sudo -S cat`     — password-based sudo (when password auth is configured)
   *   4. exec `sudo cat`        — NOPASSWD sudo (key-based auth where sudo needs no password)
   */
  // @group Security : Shell metacharacter allowlist for remote file paths
  private static readonly SHELL_UNSAFE = /['"`$|&;<>(){}\\\n\r\0]/;

  private static validateRemotePath(remotePath: string): boolean {
    if (!remotePath) return false;
    if (remotePath.includes('..')) return false;
    if (RemoteConnection.SHELL_UNSAFE.test(remotePath)) return false;
    if (!/\.(log|gz)$/i.test(remotePath)) return false;
    return true;
  }

  async streamFileToResponse(remotePath: string, res: import('express').Response, fileName: string): Promise<void> {
    // Validate path before any shell interpolation (fallback methods 2-4 use exec)
    if (!RemoteConnection.validateRemotePath(remotePath)) {
      if (!res.headersSent) res.status(400).json({ success: false, error: 'Invalid log file path' });
      return;
    }

    const setHeaders = () => {
      if (!res.headersSent) {
        res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      }
    };

    const escapeRemotePathForShell = (value: string): string => {
      if (/[\0\n\r]/.test(value)) {
        throw new Error('Invalid remote path');
      }
      return `'${value.replace(/'/g, `'\"'\"'`)}'`;
    };

    let escapedRemotePath: string;
    try {
      escapedRemotePath = escapeRemotePathForShell(remotePath);
    } catch {
      if (!res.headersSent) {
        res.status(400).json({ success: false, error: 'Invalid remote path' });
      }
      return;
    }

    // @group StreamFileToResponse : Helper — pipe an exec channel stdout to response
    const pipeExec = (cmd: string, sudoPassword?: string): Promise<'ok' | 'empty' | 'error'> =>
      new Promise((resolve) => {
        this.client.exec(cmd, (err, channel) => {
          if (err) { resolve('error'); return; }

          if (sudoPassword) {
            channel.stdin.write(sudoPassword + '\n');
          }
          channel.stdin.end();

          let hasData = false;

          channel.on('data', (chunk: Buffer) => {
            if (!hasData) { setHeaders(); hasData = true; }
            res.write(chunk);
          });

          channel.on('close', (code: number | null) => {
            if (hasData) { res.end(); resolve('ok'); }
            else resolve(code === 0 ? 'empty' : 'error');
          });

          channel.on('error', () => resolve('error'));
          channel.stderr.resume(); // Discard stderr so it doesn't block the channel
        });
      });

    // ── 1. SFTP (preferred — real streaming, no exec overhead) ──────────
    const sftpOk = await new Promise<boolean>((resolve) => {
      this.client.sftp((err, sftp) => {
        if (err) { resolve(false); return; }
        const stream = sftp.createReadStream(remotePath);
        let hasData = false;

        stream.on('data', (chunk: Buffer) => {
          if (!hasData) { setHeaders(); hasData = true; }
          res.write(chunk);
        });
        stream.on('end',   () => { if (hasData) { res.end(); resolve(true); } else resolve(false); });
        stream.on('error', () => resolve(false));
      });
    });
    if (sftpOk) return;

    // ── 2. Plain cat ─────────────────────────────────────────────────────
    if (await pipeExec(`cat -- ${escapedRemotePath}`) === 'ok') return;

    // ── 3. sudo -S cat (password auth) ───────────────────────────────────
    if (this.config.password) {
      if (await pipeExec(`sudo -S cat -- ${escapedRemotePath}`, this.config.password) === 'ok') return;
    }

    // ── 4. sudo cat without -S (NOPASSWD / key-based auth) ───────────────
    if (await pipeExec(`sudo cat -- ${escapedRemotePath}`) === 'ok') return;

    // All attempts failed
    if (!res.headersSent) {
      res.status(403).json({ success: false, error: 'Cannot read log file — check file permissions or sudo configuration' });
    }
  }

  /**
   * Stream a remote .gz file to an HTTP response, decompressing it on the fly.
   * Uses SFTP + local zlib.createGunzip() pipeline — no server-side buffering.
   * Falls back to exec `zcat` if SFTP is unavailable.
   */
  async streamGzFileToResponse(remotePath: string, res: import('express').Response, fileName: string): Promise<void> {
    if (!RemoteConnection.validateRemotePath(remotePath)) {
      if (!res.headersSent) res.status(400).json({ success: false, error: 'Invalid log file path' });
      return;
    }

    const zlib = require('zlib') as typeof import('zlib');
    const setHeaders = () => {
      if (!res.headersSent) {
        res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      }
    };

    // ── SFTP + local gunzip (preferred — no exec, streaming, no buffering) ──
    const sftpOk = await new Promise<boolean>((resolve) => {
      this.client.sftp((err, sftp) => {
        if (err) { resolve(false); return; }
        const inputStream = sftp.createReadStream(remotePath);
        const gunzip      = zlib.createGunzip();
        setHeaders();
        inputStream.pipe(gunzip).pipe(res);
        gunzip.on('finish', () => resolve(true));
        gunzip.on('error', () => { inputStream.destroy(); resolve(false); });
        inputStream.on('error', () => resolve(false));
      });
    });
    if (sftpOk) return;

    // ── Fallback: exec zcat and buffer (path already validated) ──────────
    if (!res.headersSent) {
      const result = await this.executeCommand(`zcat -- "${remotePath}" 2>/dev/null`);
      const decompressed = result.stdout ||
        (await this.executeCommand(`sudo zcat -- "${remotePath}" 2>/dev/null`)).stdout;
      if (decompressed) {
        setHeaders();
        res.send(decompressed);
      } else if (!res.headersSent) {
        res.status(500).json({ success: false, error: 'Could not decompress file' });
      }
    }
  }

  /**
   * Check if PM2 is installed on the remote server
   * Uses multiple detection methods for better reliability
   */
  async checkPM2Installation(): Promise<boolean> {
    try {
      // Method 1: Try running pm2 --version directly (most reliable)
      try {
        const versionResult = await this.executeCommand('pm2 --version');
        if (versionResult.code === 0 && versionResult.stdout.trim()) {
          console.log(`PM2 detected via version check: ${versionResult.stdout.trim()}`);
          this.isPM2Installed = true;
          return true;
        }
      } catch (error) {
        console.log('PM2 version check failed, trying alternative methods');
      }

      // Method 2: Check common installation paths
      const pathChecks = [
        'which pm2',
        'command -v pm2',
        'ls -la /usr/local/bin/pm2',
        'ls -la ~/.npm-global/bin/pm2',
        'ls -la ~/node_modules/.bin/pm2',
        'find /usr -name "pm2" -type f -executable 2>/dev/null | head -1'
      ];

      for (const pathCheck of pathChecks) {
        try {
          const result = await this.executeCommand(pathCheck);
          if (result.code === 0 && result.stdout.trim() && !result.stdout.includes('not found')) {
            console.log(`PM2 found via: ${pathCheck} -> ${result.stdout.trim()}`);
            this.isPM2Installed = true;
            return true;
          }
        } catch (error) {
          // Continue to next method
          continue;
        }
      }

      // Method 3: Try with full environment loading
      try {
        const envResult = await this.executeCommand('bash -l -c "pm2 --version"');
        if (envResult.code === 0 && envResult.stdout.trim()) {
          console.log(`PM2 detected via bash login shell: ${envResult.stdout.trim()}`);
          this.isPM2Installed = true;
          return true;
        }
      } catch (error) {
        console.log('PM2 not found via bash login shell');
      }

      // Method 4: Try npm ls -g pm2
      try {
        const npmResult = await this.executeCommand('npm ls -g pm2 --depth=0');
        if (npmResult.code === 0 && !npmResult.stdout.includes('(empty)')) {
          console.log('PM2 detected via npm global list');
          this.isPM2Installed = true;
          return true;
        }
      } catch (error) {
        console.log('PM2 not found via npm global list');
      }

      console.log('PM2 not detected via any method');
      this.isPM2Installed = false;
      return false;
    } catch (error) {
      console.error('Error during PM2 installation check:', error);
      this.isPM2Installed = false;
      return false;
    }
  }

  /**
   * Ordered list of command builders tried when resolving the pm2 binary.
   * The index of the first successful builder is cached so that subsequent
   * calls (including streaming commands) reuse the same invocation.
   */
  private static readonly PM2_BUILDERS: PM2Invocation[] = [
    command => command('pm2'),
    ...['-l', '-i', '-li'].map(flags => (command: (binary: string) => string) =>
      `bash ${flags} -c ${shellArgument(command('pm2'))}`),
    ...['/usr/local/bin/pm2', '/usr/bin/pm2', '~/.npm-global/bin/pm2', '~/.npm/bin/pm2', '~/node_modules/.bin/pm2']
      .map(binary => (command: (binary: string) => string) => command(binary)),
    command => `. ~/.nvm/nvm.sh && ${command('pm2')}`,
    command => `. ~/.nvm/nvm.sh && nvm use --lts && ${command('pm2')}`,
    command => `. /usr/share/nvm/init-nvm.sh && ${command('pm2')}`,
    // not npx: it would fetch PM2 from the internet and start it there without anybody having asked
  ];

  /** Index into PM2_BUILDERS of the invocation that actually works on this host. -1 = not yet resolved. */
  private resolvedBuilderIndex = -1;

  /**
   * Execute a PM2 command with proper PATH handling.
   * The first successful invocation is cached so later calls (and streaming
   * commands) reuse the same shell/binary path without re-probing.
   */
  async executePM2Command(pm2Args: string, options?: RemoteCommandOptions): Promise<CommandResult> {
    const invoke = (binary: string) => `${binary} ${pm2Args}`;
    // Fast path: reuse the builder we already know works on this host
    if (this.resolvedBuilderIndex >= 0) {
      return this.executeCommand(RemoteConnection.PM2_BUILDERS[this.resolvedBuilderIndex](invoke), undefined, options);
    }

    let lastError: any = null;
    for (let i = 0; i < RemoteConnection.PM2_BUILDERS.length; i++) {
      const command = RemoteConnection.PM2_BUILDERS[i](invoke);
      try {
        const result = await this.executeCommand(command, undefined, options);
        if (result.code === 0) {
          this.resolvedBuilderIndex = i; // Cache for all future calls on this connection
          console.log(`[executePM2Command] Resolved pm2 via builder[${i}]: ${command.substring(0, 60)}`);
          return result;
        }
        lastError = new Error(`Command failed (code ${result.code}): ${result.stderr}`);
      } catch (error) {
        if (options?.signal?.aborted) throw error;
        lastError = error;
      }
    }

    throw lastError || new Error(`Failed to execute PM2 command: ${pm2Args}`);
  }

  /** Resolve PM2 before mutating so a failed action is never retried by another builder. */
  private async executeClusterInvocation(invoke: (binary: string) => string): Promise<CommandResult> {
    if (this.resolvedBuilderIndex < 0) await this.executePM2Command('--version');
    const build = RemoteConnection.PM2_BUILDERS[this.resolvedBuilderIndex];
    // Run path resolution and the action as the same SSH/sudo user.
    const result = await this.executeCommand(`sh -c ${shellArgument(build(invoke))}`, undefined, { logCommand: false });
    if (result.code !== 0) throw new Error('Remote PM2 cluster command failed');
    return result;
  }

  async runClusterCommand(args: string[]): Promise<void> {
    await this.executeClusterInvocation(binary => `${binary} ${args.map(shellArgument).join(' ')}`);
  }

  async clusterWorkingDirectory(): Promise<string> {
    const result = await this.executeClusterInvocation(() => 'pwd -P');
    // Interactive shell builders can print a banner before the command output.
    const directory = result.stdout.trimEnd().split('\n').pop();
    if (!directory?.startsWith('/')) throw new Error('Remote PM2 working directory is unavailable');
    return directory;
  }

  /** PM2's CLI strips exec_mode on restart. Update just this worker through its daemon API. */
  async changeClusterMode(id: number, mode: 'fork' | 'cluster'): Promise<void> {
    const script = `
      const [binary, id, mode] = process.argv.slice(1);
      const path = require('path');
      const binaryDir = path.dirname(require('fs').realpathSync(binary));
      const pm2 = require(require.resolve('pm2', { paths: [binaryDir] }));
      const finish = err => { pm2.disconnect(); process.exitCode = err ? 1 : 0; };
      pm2.connect(err => {
        if (err) return finish(err);
        pm2.Client.executeRemote('restartProcessId', {
          id: Number(id), env: { current_conf: { exec_mode: mode + '_mode' } }
        }, finish);
      });
    `;
    await this.executeClusterInvocation(binary =>
      `node -e ${shellArgument(script)} "$(command -v ${binary})" ${shellArgument(String(id))} ${shellArgument(mode)}`);
  }

  /**
   * Get PM2 processes from the remote server
   */
  async getPM2Processes(): Promise<any[]> {
    if (!this._isConnected) {
      await this.connect();
    }

    let result: CommandResult;
    try {
      // executePM2Command tries all known paths/shells before giving up
      result = await this.executePM2Command('jlist');
      this.isPM2Installed = true;
    } catch (err) {
      // All path attempts failed — PM2 is genuinely not found
      console.error('Error getting PM2 processes:', err);
      throw new Error('PM2 is not installed or not accessible on the remote server. Please install PM2 globally using: npm install -g pm2');
    }

    // Extract the JSON array from the output (pm2 jlist may include extra lines)
    let cleanedOutput = result.stdout.trim();
    const startIndex = cleanedOutput.indexOf('[');
    const endIndex = cleanedOutput.lastIndexOf(']') + 1;

    if (startIndex !== -1 && endIndex > 0) {
      cleanedOutput = cleanedOutput.substring(startIndex, endIndex);
    } else {
      console.log('Invalid PM2 jlist output, returning empty list. Raw:', result.stdout);
      return [];
    }

    try {
      const processList = JSON.parse(cleanedOutput);
      // Return the full PM2 process shape (pm2_env + monit) so all frontend
      // components work without modification when viewing a remote server.
      return processList.map((proc: any) => ({
        pid:   proc.pid   || 0,
        pm_id: proc.pm_id || 0,
        name:  proc.name  || '',
        monit: {
          cpu:    proc.monit ? (proc.monit.cpu    || 0) : 0,
          memory: proc.monit ? (proc.monit.memory || 0) : 0,
        },
        pm2_env: {
          // identity
          pm_id:     proc.pm_id || 0,
          name:      proc.name  || '',
          namespace: proc.pm2_env?.namespace  || 'default',
          version:   proc.pm2_env?.version    || '',
          versioning: proc.pm2_env?.versioning || null,
          // timing
          pm_uptime:  proc.pm2_env?.pm_uptime  || 0,
          created_at: proc.pm2_env?.created_at || 0,
          // paths
          pm_cwd:        proc.pm2_env?.pm_cwd        || '',
          pm_exec_path:  proc.pm2_env?.pm_exec_path  || '',
          pm_out_log_path: proc.pm2_env?.pm_out_log_path || '',
          pm_err_log_path: proc.pm2_env?.pm_err_log_path || '',
          // runtime
          exec_interpreter: proc.pm2_env?.exec_interpreter || 'node',
          exec_mode:  proc.pm2_env?.exec_mode  || 'fork',
          instances:  proc.pm2_env?.instances  || 1,
          node_args:  proc.pm2_env?.node_args  || [],
          args:       proc.pm2_env?.args,
          status:     proc.pm2_env?.status     || 'unknown',
          restart_time:       proc.pm2_env?.restart_time       || 0,
          unstable_restarts:  proc.pm2_env?.unstable_restarts  || 0,
          autorestart: proc.pm2_env?.autorestart ?? true,
          watch:       proc.pm2_env?.watch      || false,
          env:         proc.pm2_env?.env        || {},
        },
      }));
    } catch (error) {
      console.error('Error parsing PM2 process list:', error);
      console.log('Raw output:', result.stdout);
      return [];
    }
  }

  /**
   * Format uptime to human readable format
   */  private formatUptime(timestamp: number): string {
    if (!timestamp || isNaN(timestamp)) return 'N/A';
    
    try {
      const uptime = Date.now() - timestamp;
      if (uptime < 0) return 'N/A'; // Invalid timestamp
      
      const seconds = Math.floor(uptime / 1000);
      
      if (seconds < 60) {
        return `${seconds}s`;
      } else if (seconds < 3600) {
        return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
      } else if (seconds < 86400) {
        const hours = Math.floor(seconds / 3600);
        const mins = Math.floor((seconds % 3600) / 60);
        return `${hours}h ${mins}m`;
      } else {
        const days = Math.floor(seconds / 86400);
        const hours = Math.floor((seconds % 86400) / 3600);
        return `${days}d ${hours}h`;
      }
    } catch (error) {
      console.error('Error formatting uptime:', error);
      return 'N/A';
    }
  }

  /**
   * Start a PM2 process
   */
  async startPM2Process(processName: string): Promise<CommandResult> {
    return await this.executePM2Command(`start ${processName}`);
  }

  /**
   * Stop a PM2 process
   */
  async stopPM2Process(processName: string): Promise<CommandResult> {
    return await this.executePM2Command(`stop ${processName}`);
  }

  /**
   * Restart a PM2 process
   */
  async restartPM2Process(processName: string): Promise<CommandResult> {
    return await this.executePM2Command(`restart ${processName}`);
  }

  /**
   * Delete a PM2 process
   */
  async deletePM2Process(processName: string): Promise<CommandResult> {
    return await this.executePM2Command(`delete ${processName}`);
  }

  /**
   * Install PM2 on the remote server
   */
  async installPM2(): Promise<CommandResult> {
    try {
      console.log('Attempting to install PM2 on remote server...');
      
      // Try different installation methods
      const installCommands = [
        'npm install -g pm2',                     // Standard global install
        'sudo npm install -g pm2',                // With sudo if needed
        'npm install -g pm2 --unsafe-perm=true', // With unsafe permissions
      ];

      let lastResult: CommandResult | null = null;
      
      for (const command of installCommands) {
        try {
          const result = await this.executeCommand(command, command.includes('sudo'));
          if (result.code === 0) {
            console.log(`PM2 installed successfully with: ${command}`);
            
            // Verify installation
            const isPM2Installed = await this.checkPM2Installation();
            if (isPM2Installed) {
              this.isPM2Installed = true;
              return result;
            }
          }
          lastResult = result;
        } catch (error) {
          console.log(`Failed to install PM2 with command: ${command}`);
          lastResult = {
            stdout: '',
            stderr: error instanceof Error ? error.message : 'Unknown error',
            code: 1
          };
        }
      }

      return lastResult || {
        stdout: '',
        stderr: 'Failed to install PM2 with any method',
        code: 1
      };
    } catch (error) {
      console.error('Error installing PM2:', error);
      throw error;
    }
  }

  /**
   * Get system information from the remote server
   */
  async getSystemInfo(): Promise<{ hostname: string; cpus: number; cpu: number | null; memory: { total: number; free: number; used: number }; uptime: number }> {
    // one question instead of eight; the processor is read twice, half a second apart, for how busy it really is
    const ask = 'hostname; cat /proc/uptime; grep MemTotal /proc/meminfo; grep MemAvailable /proc/meminfo; grep -c ^processor /proc/cpuinfo; head -1 /proc/stat; sleep 0.5; head -1 /proc/stat';
    const r = await this.executeCommand(`sh -c ${shellArgument(ask)}`, undefined, { logCommand: false, timeoutMs: 15000 }), text = r.stdout, num = (re: RegExp) => +(re.exec(text)?.[1] ?? 0);
    const total = num(/MemTotal:\s+(\d+)/) * 1024, free = num(/MemAvailable:\s+(\d+)/) * 1024; if (!total) throw new Error('هذا السيرفر ما يعطي قياساته (يمكن مو لينكس).');
    const stat = [...text.matchAll(/^cpu\s+(.+)$/gm)].map(m => m[1].trim().split(/\s+/).slice(0, 8).map(Number)), sum = (x: number[]) => x.reduce((n, v) => n + v, 0), idle = (x: number[]) => x[3] + (x[4] || 0);
    const all = stat.length === 2 ? sum(stat[1]) - sum(stat[0]) : 0;
    return { hostname: text.split('\n')[0].trim(), cpus: num(/^(\d+)$/m), cpu: all > 0 ? Math.round(100 * (1 - (idle(stat[1]) - idle(stat[0])) / all)) : null, memory: { total, free, used: total - free }, uptime: num(/^([\d.]+) [\d.]+$/m) };
  }
}

/**
 * Interface for saved connection configuration
 */
export interface SavedConnectionConfig extends RemoteConnectionConfig {
  id: string;
}

/**
 * Connection manager to handle multiple remote connections
 */
export class RemoteConnectionManager {
  private connections: Map<string, RemoteConnection> = new Map();
  private configFilePath: string;
  
  constructor() {
    this.configFilePath = configPath('remote-connections.json');
    this.loadConnectionsFromDisk();
  }
  // the fingerprint is kept as soon as it is known
  private watch(connection: RemoteConnection): RemoteConnection { connection.on('hostkey', () => this.saveConnectionsToDisk()); return connection; }

  /**
   * Create a new remote connection
   * @param config Connection configuration
   * @returns The connection ID
   */
  createConnection(config: RemoteConnectionConfig): string {
    const connectionId = `${config.host}-${config.port}-${config.username}`;
    
    if (this.connections.has(connectionId)) throw new Error('هذا السيرفر مضاف من قبل. عدّله من القائمة.');
    
    const connection = this.watch(new RemoteConnection(config));
    this.connections.set(connectionId, connection);
    
    // Save the updated connections to disk
    this.saveConnectionsToDisk();
    
    return connectionId;
  }

  /**
   * Update an existing remote connection
   * @param connectionId The connection ID
   * @param config New connection configuration
   * @returns True if the connection was updated, false if it didn't exist
   */
  async updateConnection(connectionId: string, config: RemoteConnectionConfig): Promise<boolean> {
    const existingConnection = this.connections.get(connectionId);
    
    if (!existingConnection) {
      return false;
    }
    
    // Close the existing connection if it's active
    if (existingConnection.isConnected()) {
      await existingConnection.disconnect();
    }
    
    // Get the old config to preserve password if not provided in update
    const oldConfig = existingConnection.getFullConfig();
    
    // If password is not provided in the update, keep the old one
    const updatedConfig: RemoteConnectionConfig = {
      ...config,
      // a new way in replaces the old one; nothing new leaves it as it is
      ...(config.password || config.privateKey ? { password: config.password, privateKey: config.privateKey, passphrase: config.passphrase } : { password: oldConfig.password, privateKey: oldConfig.privateKey, passphrase: oldConfig.passphrase }),
      hostKey: undefined
    };
    
    // Create a new connection with updated config
    const newConnection = this.watch(new RemoteConnection(updatedConfig));
    
    // Replace the old connection with the new one
    this.connections.set(connectionId, newConnection);
    
    // Save the updated connections to disk
    this.saveConnectionsToDisk();
    
    return true;
  }

  /**
   * Get a connection by ID
   * @param connectionId The connection ID
   */
  getConnection(connectionId: string): RemoteConnection | undefined {
    return this.connections.get(connectionId);
  }
  /**
   * Close a connection by ID (disconnect but keep the configuration)
   * @param connectionId The connection ID
   */
  async closeConnection(connectionId: string): Promise<boolean> {
    const connection = this.connections.get(connectionId);
    
    if (connection) {
      await connection.disconnect();
      return true;
    }
    
    return false;
  }

  /**
   * Close all connections
   */  async closeAllConnections(): Promise<void> {
    const closePromises = Array.from(this.connections.values()).map((conn) => conn.disconnect());
    await Promise.all(closePromises);
    this.connections.clear();
  }
  
  /**
   * Get all connections
   * @returns Map of all connections
   */
  getAllConnections(): Map<string, RemoteConnection> {
    return this.connections;
  }
    /**
   * Delete a connection by ID
   * @param connectionId The connection ID
   * @returns True if the connection was deleted, false if it didn't exist
   */
  deleteConnection(connectionId: string): boolean {
    const deleted = this.connections.delete(connectionId);
    if (deleted) {
      // Save the updated connections to disk
      this.saveConnectionsToDisk();
    }
    return deleted;
  }
  /**
   * Load connection configurations from disk
   */
  private loadConnectionsFromDisk(): void {
    try {
      const fs = require('fs');
      const path = require('path');
      const { decrypt } = require('./encryption');
      
      // Ensure the config directory exists
      const configDir = path.dirname(this.configFilePath);
      if (!fs.existsSync(configDir)) {
        fs.mkdirSync(configDir, { recursive: true });
      }
      
      // Create the file with default content if it doesn't exist
      if (!fs.existsSync(this.configFilePath)) {
        fs.writeFileSync(this.configFilePath, JSON.stringify({ connections: [] }, null, 2));
      }
      
      // Read the configuration file
      const data = fs.readFileSync(this.configFilePath, 'utf8');
      const config = JSON.parse(data);
      
      if (config && Array.isArray(config.connections)) {
        // Create connections from saved configs
        config.connections.forEach((conn: SavedConnectionConfig) => {          const connectionConfig: RemoteConnectionConfig = {
            name: conn.name,
            host: conn.host,
            port: conn.port,
            username: conn.username,
            // Decrypt sensitive data if it exists
            password: conn.password ? decrypt(conn.password) : undefined,
            privateKey: conn.privateKey ? decrypt(conn.privateKey) : undefined,
            passphrase: conn.passphrase ? decrypt(conn.passphrase) : undefined,
            useSudo: conn.useSudo,
            hostKey: conn.hostKey
          };
          
          // Re-create the connection with the original ID
          const connection = this.watch(new RemoteConnection(connectionConfig));
          this.connections.set(conn.id, connection);
        });
        
        console.log(`Loaded ${config.connections.length} remote connections from disk`);
      }
    } catch (error) {
      console.error('Error loading remote connections from disk:', error);
    }
  }
    /**
   * Save connection configurations to disk
   */
  private saveConnectionsToDisk(): void {
    try {
      const fs = require('fs');
      const path = require('path');
      const { encrypt } = require('./encryption');
      
      // Ensure the config directory exists
      const configDir = path.dirname(this.configFilePath);
      if (!fs.existsSync(configDir)) {
        fs.mkdirSync(configDir, { recursive: true });
      }
        // Convert connections map to serializable array with encrypted sensitive data
      const savedConnections = Array.from(this.connections.entries()).map(([id, conn]) => {
        // Get the original configuration to access sensitive data
        const config = conn.getFullConfig();
          return {
          id,
          name: conn.name,
          host: conn.host,
          port: conn.port,
          username: conn.username,
          password: config.password ? encrypt(config.password) : undefined,
          privateKey: config.privateKey ? encrypt(config.privateKey) : undefined,
          passphrase: config.passphrase ? encrypt(config.passphrase) : undefined,
          useSudo: config.useSudo,
          hostKey: config.hostKey
        };
      });
      
      // Write to file
      fs.writeFileSync(this.configFilePath, JSON.stringify({ 
        connections: savedConnections 
      }, null, 2));
      
      console.log(`Saved ${savedConnections.length} remote connections to disk`);
    } catch (error) {
      console.error('Error saving remote connections to disk:', error);
    }
  }
}

// Create a singleton instance of the connection manager
export const remoteConnectionManager = new RemoteConnectionManager();
