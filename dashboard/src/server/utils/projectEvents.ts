// @group ProjectEvents : what each part of the dashboard keeps about a project, so that deleting a project can remove all of it and
// check afterwards. Every part registers its own "trace" here (this also avoids circular imports).
export interface Trace {
  key: string;
  label: string; // for the owner, in the warning before and in the result after
  count: (name: string) => number | Promise<number>;
  remove: (name: string) => unknown;
  names?: () => string[]; // every project this part still knows (self-repair clears what belongs to projects that are gone)
  hidden?: boolean; // small bookkeeping nobody needs to read about (it is still removed and checked)
}
const traces: Trace[] = [];
export const registerTrace = (t: Trace) => { const i = traces.findIndex(x => x.key === t.key); if (i >= 0) traces[i] = t; else traces.push(t); };
export const projectTraces = (): readonly Trace[] => traces;
