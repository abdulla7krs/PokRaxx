// What the window and the part behind it tell each other.
export type Lang = 'ar' | 'en';
export type BrandId = 'xiaomi' | 'samsung' | 'google' | 'oppo' | 'vivo' | 'huawei' | 'honor' | 'tecno' | 'other';
export type PhoneState = 'none' | 'seen' | 'asks' | 'offline' | 'ready' | 'many';
export interface PhoneInfo { state: PhoneState; brand: BrandId; name: string; serial?: string; android?: string; sdk?: number; abi?: string }
export type Mark = 'ok' | 'warn' | 'bad';
export type LookId = 'android' | 'cpu' | 'space' | 'battery' | 'net' | 'termux' | 'server';
export interface Look { fine: boolean; items: { id: LookId; mark: Mark; value: string }[]; server: 'none' | 'here' | 'elsewhere'; here: Here | null }
export const STEPS = ['apps', 'open', 'send', 'base', 'ubuntu', 'server', 'start'] as const;
export type StepId = (typeof STEPS)[number] | 'old' | 'wipe' | 'back' | 'away';
// what the owner wants with a phone that has a PokRaxx server already: made new with his projects, started over, or taken away for good
export type Plan = 'renew' | 'fresh' | 'gone';
export interface Here { projects: string[]; kind: string; host: string; tunnel: string; paused: boolean; newer: boolean /* this app brings a newer dashboard */ }
// the tunnels in his Cloudflare account, and the names of the domain he has approved that lead to them
export interface Name { id: string; host: string }
export interface Tunnel { id: string; name: string; hosts: Name[]; state: 'on' | 'off' | 'never'; since: number; ours: boolean; now: boolean }
// who has the name that was asked for
// lock: a Cloudflare Access lock stands before the name, so it belongs to something else of his. ours: PokRaxx made the tunnel it leads to
export interface Held { host: string; way: 'tunnel' | 'gone' | 'site' | 'lock'; tunnel: string; ours: boolean; state: Tunnel['state']; others: string[]; what: string }
// the fingerprints that open the address
export interface Print { id: string; name: string; made: number; used: number }
export interface Prints { stage: 'idle' | 'busy' | 'open' | 'failed'; list: Print[]; why: string }
export interface Account { stage: 'closed' | 'browser' | 'busy' | 'open' | 'failed'; tunnels: Tunnel[]; why: string }
export type FailCode = 'cable' | 'refused' | 'space' | 'termux' | 'damaged' | 'used' | 'stopped' | 'password' | 'unknown';
export interface Job { on: boolean; plan: Plan | null; steps: StepId[]; step: StepId; part: number; all: number; spent: number; left: number | null; asks: null | 'tap' | 'browser' | 'remove'; line: string; fail: null | { code: FailCode; detail: string } }
export type LinkKind = 'cloudflare' | 'ngrok' | 'quick';
export type LinkStage = 'idle' | 'browser' | 'making' | 'waiting' | 'ready' | 'failed';
export interface Link { kind: LinkKind | null; stage: LinkStage; url: string; why: string; held?: Held | null }
export interface Finger { stage: 'idle' | 'waiting' | 'done' | 'failed'; url: string; until: number; why: string }
export type CheckId = 'home' | 'keys' | 'cable' | 'door' | 'names' | 'https' | 'password' | 'finger';
export interface Check { id: CheckId; mark: 'wait' | 'run' | Mark; note: string }
export interface State { phone: PhoneInfo; look: Look | null; job: Job | null; link: Link; finger: Finger; checks: Check[]; checked: boolean; shelves: ('ok' | 'off' | 'bad')[]; installed: boolean; keys: number; account: Account; prints: Prints; dash: 'idle' | 'busy' | 'failed'; lang: Lang; version: string; os: string }
export type Command =
  | { do: 'lang'; lang: Lang } | { do: 'look' } | { do: 'install'; password: string } | { do: 'stop' } | { do: 'again' } | { do: 'link'; kind: LinkKind; name?: string; token?: string } | { do: 'unlink' }
  | { do: 'plan'; plan: Plan; password?: string } | { do: 'skip' } | { do: 'account' } | { do: 'drop'; id: string; name: string } | { do: 'drophost'; id: string; host: string } | { do: 'take'; name: string } | { do: 'dropold' } | { do: 'pause'; on: boolean } | { do: 'newname' }
  | { do: 'prints' } | { do: 'dropprint'; id: string } | { do: 'nameprint'; id: string; name: string } | { do: 'dashup' }
  | { do: 'find' } | { do: 'finger' } | { do: 'check' } | { do: 'open'; what: 'dashboard' | 'youtube' | 'ngrok' | 'cloudflare' | 'log' | 'licences' | 'address' | 'site' | 'lock' } | { do: 'video'; on: boolean };
export interface Answer { ok: boolean; why?: string }
export interface Bridge { state(): Promise<State>; on(cb: (s: State) => void): () => void; act(c: Command): Promise<Answer>; video(cb: (chunk: Uint8Array | null) => void): () => void; lines(cb: (l: string[]) => void): () => void; usb(list: { vendor: number; product: string; maker: string; debug: boolean }[]): void }
declare global { interface Window { pokraxx: Bridge } }
