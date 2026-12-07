import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { AppError } from '../middlewares/errorHandler.js';

// Compiled storefront styles (npm run build:css). Works from both src/services and dist/services.
const STOREFRONT_CSS_FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public/storefront.css');

export interface SiteDeploymentInfo {
  url: string;
  deploymentId: string;
  status: string;
  deployedAt: string;
}

export interface RenderServiceStatus {
  configured: boolean;
  provider: 'render';
  serviceId?: string;
  serviceName?: string;
  serviceUrl?: string | null;
  suspended?: string;
  latestDeploy?: {
    id: string;
    status: string;
    createdAt?: string;
    finishedAt?: string | null;
  } | null;
  message?: string;
}

const VERCEL_API = 'https://api.vercel.com';
const RENDER_API = 'https://api.render.com/v1';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function getPublicBackendUrl(): string {
  const raw = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (!raw || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(raw)) {
    return '';
  }
  return raw;
}

function buildVercelProjectName(slug: string): string {
  const prefix = (process.env.VERCEL_PROJECT_PREFIX || 'waas')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-|-$/g, '');
  const safeSlug = slug
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-|-$/g, '');
  const combined = [prefix, safeSlug].filter(Boolean).join('-');
  return (combined || 'waas-site').slice(0, 90);
}

function buildVercelQuery(): string {
  const teamId = (process.env.VERCEL_TEAM_ID || '').trim();
  return teamId ? `?teamId=${encodeURIComponent(teamId)}` : '';
}

function formatHttpsUrl(hostOrUrl: string): string {
  const trimmed = hostOrUrl.trim().replace(/\/+$/, '');
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

export async function deploySiteToVercel(params: {
  slug: string;
  siteName: string;
  html: string;
  adminHtml?: string;
}): Promise<SiteDeploymentInfo | undefined> {
  // Publish locally only (no Vercel upload). Used by the automated tests and for offline work.
  if (process.env.SKIP_VERCEL_DEPLOY === 'true') return undefined;
  const token = (process.env.VERCEL_TOKEN || '').trim();
  if (!token) {
    throw new AppError(
      'Vercel deployment requires VERCEL_TOKEN to be configured in environment variables.',
      503
    );
  }

  const projectName = buildVercelProjectName(params.slug);
  const query = buildVercelQuery();
  const backendUrl = getPublicBackendUrl();

  const files: Array<{ file: string; data: string }> = [
    { file: 'index.html', data: params.html },
  ];

  // Without a public backend the page links to /storefront.css on its own domain,
  // so ship the stylesheet with the deployment.
  if (fs.existsSync(STOREFRONT_CSS_FILE)) {
    files.push({ file: 'storefront.css', data: fs.readFileSync(STOREFRONT_CSS_FILE, 'utf8') });
  }

  if (params.adminHtml) {
    files.push({ file: 'admin.html', data: params.adminHtml });
  }

  const rewrites: Array<{ source: string; destination: string }> = [];
  if (backendUrl) {
    rewrites.push(
      { source: '/api/(.*)', destination: `${backendUrl}/api/$1` },
      { source: '/uploads/(.*)', destination: `${backendUrl}/uploads/$1` },
      { source: '/storefront.css', destination: `${backendUrl}/storefront.css` }
    );
  }
  if (params.adminHtml) {
    rewrites.push(
      { source: '/admin', destination: '/admin.html' },
      { source: '/admin/(.*)', destination: '/admin.html' }
    );
  }

  if (rewrites.length > 0) {
    files.push({
      file: 'vercel.json',
      data: JSON.stringify({ rewrites }, null, 2),
    });
  }

  const createRes = await fetch(`${VERCEL_API}/v13/deployments${query}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: projectName,
      target: 'production',
      files,
      projectSettings: {
        framework: null,
      },
    }),
  });

  const createData: any = await createRes.json().catch(() => ({}));
  if (!createRes.ok || !createData?.id) {
    const errMsg = createData?.error?.message || createData?.message || `Vercel API error (${createRes.status})`;
    throw new AppError(`Vercel deployment failed: ${errMsg}`, 502);
  }

  const deploymentId: string = createData.id;
  let finalData: any = createData;
  const maxAttempts = 30;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const state = String(finalData?.readyState || finalData?.status || '').toUpperCase();
    if (state === 'READY') {
      break;
    }
    if (state === 'ERROR' || state === 'CANCELED') {
      const reason = finalData?.errorMessage || finalData?.error?.message || state;
      throw new AppError(`Vercel deployment did not succeed (${reason}).`, 502);
    }

    await sleep(2000);

    const pollRes = await fetch(`${VERCEL_API}/v13/deployments/${encodeURIComponent(deploymentId)}${query}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!pollRes.ok) {
      throw new AppError(`Unable to check Vercel deployment status (${pollRes.status}).`, 502);
    }
    finalData = await pollRes.json();
  }

  const finalState = String(finalData?.readyState || finalData?.status || '').toUpperCase();
  if (finalState !== 'READY') {
    throw new AppError('Vercel deployment timed out before reaching READY state.', 504);
  }

  // Prefer the project's own production domain (<project>.vercel.app). The team-scoped
  // aliases and deployment URLs sit behind Vercel's deployment protection by default,
  // so visitors would be sent to a Vercel login page instead of the storefront.
  const productionHost = `${projectName}.vercel.app`;
  const readAliases = (data: any): string[] =>
    Array.isArray(data?.alias) ? data.alias.map((a: unknown) => String(a).toLowerCase()) : [];
  let aliases = readAliases(finalData);
  // Aliases are attached shortly after the deployment turns READY; wait for the production one.
  for (let attempt = 0; !aliases.includes(productionHost) && attempt < 10; attempt++) {
    await sleep(1500);
    const aliasRes = await fetch(`${VERCEL_API}/v13/deployments/${encodeURIComponent(deploymentId)}${query}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!aliasRes.ok) break;
    finalData = await aliasRes.json();
    aliases = readAliases(finalData);
  }
  const candidateHost =
    aliases.find((a) => a === productionHost) ||
    aliases[0] ||
    finalData?.url ||
    createData?.url;
  if (!candidateHost || /localhost|127\.0\.0\.1/i.test(String(candidateHost))) {
    throw new AppError('Vercel did not return a valid public deployment URL.', 502);
  }

  const publicUrl = formatHttpsUrl(String(candidateHost));

  // Verify the deployed public URL actually serves HTTP 200 before marking published.
  // Redirects are not followed: a protected URL redirects to a Vercel login page, which
  // would otherwise look like a success. A new alias can take a few seconds to resolve.
  let verifyRes = await fetch(publicUrl, { method: 'GET', redirect: 'manual' });
  for (let attempt = 0; verifyRes.status !== 200 && attempt < 10; attempt++) {
    await sleep(2000);
    verifyRes = await fetch(publicUrl, { method: 'GET', redirect: 'manual' });
  }
  if (verifyRes.status !== 200) {
    throw new AppError(
      `Deployed URL (${publicUrl}) returned HTTP ${verifyRes.status} during verification.`,
      502
    );
  }

  return {
    url: publicUrl,
    deploymentId,
    status: 'ready',
    deployedAt: new Date().toISOString(),
  };
}

export async function getRenderServiceStatus(): Promise<RenderServiceStatus> {
  const apiKey = (process.env.RENDER_API_KEY || '').trim();
  const serviceId = (process.env.RENDER_SERVICE_ID || '').trim();

  if (!apiKey || !serviceId) {
    return {
      configured: false,
      provider: 'render',
      serviceUrl: getPublicBackendUrl() || null,
      message: 'RENDER_API_KEY and RENDER_SERVICE_ID are not configured in environment variables.',
    };
  }

  const headers = {
    Authorization: `Bearer ${apiKey}`,
    Accept: 'application/json',
  };

  const [serviceRes, deploysRes] = await Promise.all([
    fetch(`${RENDER_API}/services/${encodeURIComponent(serviceId)}`, { headers }),
    fetch(`${RENDER_API}/services/${encodeURIComponent(serviceId)}/deploys?limit=1`, { headers }),
  ]);

  if (!serviceRes.ok) {
    const errBody: any = await serviceRes.json().catch(() => ({}));
    throw new AppError(
      `Render API error (${serviceRes.status}): ${errBody?.message || 'Unable to fetch service status.'}`,
      502
    );
  }

  const serviceData: any = await serviceRes.json();
  const deploysData: any = deploysRes.ok ? await deploysRes.json().catch(() => []) : [];
  const latest = Array.isArray(deploysData) ? deploysData[0]?.deploy || deploysData[0] : null;

  return {
    configured: true,
    provider: 'render',
    serviceId: serviceData?.id || serviceId,
    serviceName: serviceData?.name,
    serviceUrl: serviceData?.serviceDetails?.url || getPublicBackendUrl() || null,
    suspended: serviceData?.suspended,
    latestDeploy: latest
      ? {
          id: latest.id,
          status: latest.status,
          createdAt: latest.createdAt,
          finishedAt: latest.finishedAt ?? null,
        }
      : null,
  };
}
