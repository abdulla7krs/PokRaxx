import { Router } from 'express';
import path from 'path';
import fs from 'fs';

// @group Types : Update check response shape
interface VersionInfo {
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  releaseNotes?: string;
  publishedAt?: string;
  custom: true;
}

// @group Utilities : Read the current installed version from package.json
const getCurrentVersion = (): string => {
  try {
    // Try the package root (works when run from source or dist)
    const candidates = [
      path.resolve(__dirname, '../../../package.json'),
      path.resolve(__dirname, '../../package.json'),
      path.resolve(process.cwd(), 'package.json'),
    ];
    for (const p of candidates) {
      if (fs.existsSync(p)) {
        const pkg = JSON.parse(fs.readFileSync(p, 'utf8'));
        if (pkg.name === 'ezpm2gui') return pkg.version as string;
      }
    }
  } catch {
    // fall through
  }
  return '0.0.0';
};

const router: Router = Router();

// @group CurrentVersion : GET /api/update/current — local installed version only
router.get('/current', (_req, res) => {
  res.json({
    success: true,
    data: {
      currentVersion: getCurrentVersion(),
    },
  });
});

// @group CheckUpdate : this is a customised build. The package with the same name on npm is the original, without any of the
// phone-server features, so there is never an "update" to offer and it must never be installed over this one.
router.get('/check', (_req, res) => {
  const currentVersion = getCurrentVersion();
  const result: VersionInfo = { currentVersion, latestVersion: currentVersion, updateAvailable: false, custom: true };
  res.json({ success: true, data: result });
});
router.post('/install', (_req, res) => {
  res.status(403).json({ success: false, error: 'هذي نسخة خاصة بسيرفرك. التحديث من الإنترنت مقفول لأنه يمسح كل تعديلاتها.' });
});

// @group RestartServer : POST /api/update/restart — graceful server restart (relies on process manager to respawn)
router.post('/restart', (_req, res) => {
  res.json({ success: true, message: 'Server will restart in 1 second.' });
  setTimeout(() => {
    console.log('[ezpm2gui] Graceful restart triggered via API.');
    process.exit(0);
  }, 1000);
});

export default router;
