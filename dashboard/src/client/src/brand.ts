// @group Brand : the name of this dashboard, and whose work it is. One place, read by every page.
export const NAME = 'PokRaxx';
export const MEANING = 'سيرفرات كاملة في جيبك';
export const OWNER = 'عبدالله الخروصي', OWNER_LATIN = 'Abdullah Al-Kharusi', YEAR = 2027, SITE = { name: 'abdullahkrs.com', url: 'https://abdullahkrs.com' }; // the year the owner chose for the notice
export const CHANGED_SINCE = 2026; // the licence asks for the true date of the changes: this one stays
// what it was made from. The licence asks that this name stays wherever the program goes
export const ORIGIN = { name: 'EZ PM2 GUI', author: 'Chandan Bhagat', url: 'https://github.com/thechandanbhagat/ezpm2gui' };
export const LICENCE = { name: 'AGPL-3.0', url: 'https://www.gnu.org/licenses/agpl-3.0.html' };
export const edition = (version: string): string => /-abdullah\.(\d+)$/.exec(version)?.[1] ?? version;
