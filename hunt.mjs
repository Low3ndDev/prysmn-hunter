#!/usr/bin/env node

/**
 * Prysmn Hunter v3.0
 * Finds tradie leads using Brave Search API + direct fetch.
 *
 * FREE. No Z-AI SDK needed. No Google Cloud needed. No billing.
 * Just a free Brave Search API key (2000 queries/month).
 *
 * Usage:
 *   BRAVE_API_KEY=xxx node hunt.mjs hunt --trade "plumber" --location "Blacktown NSW" [--max 20]
 *   node hunt.mjs hunt --trade "plumber" --location "Blacktown NSW"
 *   node hunt.mjs research --url "https://..."
 *   node hunt.mjs score --all
 *
 * Get your free API key:
 *   1. Go to https://brave.com/search/api/
 *   2. Sign up for free (no credit card)
 *   3. Copy your API key
 *   4. Set BRAVE_API_KEY=your_key
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(__dirname, 'data');

// ─── Helpers ───────────────────────────────────────────────────────

function log(msg, type = 'info') {
  const ts = new Date().toLocaleTimeString('en-AU', { hour12: false });
  const colors = { info: '\x1b[36m', ok: '\x1b[32m', warn: '\x1b[33m', err: '\x1b[31m', dim: '\x1b[90m', hot: '\x1b[1;32m' };
  const c = colors[type] || colors.info;
  console.log(`${colors.dim}[${ts}]${c} ${msg}\x1b[0m`);
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function parseArgs() {
  const args = process.argv.slice(2);
  const parsed = { _: [] };
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) {
      const key = args[i].slice(2);
      parsed[key] = args[i + 1] || true;
      i++;
    } else {
      parsed._.push(args[i]);
    }
  }
  return parsed;
}

function saveJSON(filename, data) {
  if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(join(DATA_DIR, filename), JSON.stringify(data, null, 2));
  log(`Saved data/${filename}`, 'dim');
}

function loadJSON(filename) {
  const fp = join(DATA_DIR, filename);
  if (!existsSync(fp)) return null;
  return JSON.parse(readFileSync(fp, 'utf-8'));
}

function normalizeUrl(url) {
  if (!url) return '';
  try {
    const u = new URL(url);
    return u.hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return url.toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\/.*$/, '');
  }
}

// ─── Brave Search API ──────────────────────────────────────────────

const BRAVE_BASE = 'https://api.search.brave.com/res/v1';

function getApiKey() {
  const key = process.env.BRAVE_API_KEY;
  if (!key) {
    log('BRAVE_API_KEY env var required', 'err');
    log('Get a free key at https://brave.com/search/api/', 'err');
    log('No credit card needed. 2000 free queries/month.', 'dim');
    log('Then: BRAVE_API_KEY=your_key node hunt.mjs hunt --trade "plumber" --location "Blacktown NSW"', 'dim');
    process.exit(1);
  }
  return key;
}

async function braveSearch(query, count = 20) {
  const key = getApiKey();
  const res = await fetch(`${BRAVE_BASE}/web/search?q=${encodeURIComponent(query)}&count=${count}&country=au&lang=en`, {
    headers: {
      'Accept': 'application/json',
      'Accept-Encoding': 'gzip',
      'X-Subscription-Token': key,
    },
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Brave API ${res.status}: ${err}`);
  }

  const data = await res.json();
  const results = (data.web?.results || []).map(r => ({
    title: r.title || '',
    url: r.url || '',
    snippet: r.description || r.extra_snippets?.join(' ') || '',
    age: r.age || '',
  }));

  return results;
}

// ─── Search Strategies ────────────────────────────────────────────

function buildQueries(trade, location) {
  return [
    `"${trade}" "${location}" -site:truelocal.com.au -site:yellowpages.com.au -site:hipages.com.au`,
    `${trade} ${location} contact phone`,
    `${trade} ${location} site:facebook.com`,
    `${trade} ${location} site:gumtree.com.au`,
    `${trade} ${location} website`,
  ];
}

const SKIP_DOMAINS = [
  'google.com', 'truelocal.com.au', 'yellowpages.com.au', 'hipages.com.au',
  'hotfrog.com.au', 'wix.com', 'wordpress.com', 'squarespace.com',
  'yelp.com', 'foursquare.com', 'instagram.com', 'linkedin.com',
  'localsearch.com.au', 'oneflare.com.au', 'serviceseeking.com.au',
  'trello.com', 'pinterest.com', 'tiktok.com', 'twitter.com',
  'youtube.com', 'reddit.com', 'wikipedia.org', 'gov.au',
  'pinterest.com', 'brave.com', 'angieslist.com', 'homeadvisor.com',
];

function isBusinessSite(url) {
  const domain = normalizeUrl(url);
  return !SKIP_DOMAINS.some(d => domain === d || domain.endsWith('.' + d));
}

function isFacebookPage(url) {
  const domain = normalizeUrl(url);
  return domain === 'facebook.com' || domain === 'm.facebook.com' || domain === 'web.facebook.com';
}

// ─── Website Checker ───────────────────────────────────────────────

async function checkWebsite(url) {
  if (!url) return { alive: false, status: 0 };
  try {
    const res = await fetch(url, {
      method: 'HEAD',
      redirect: 'follow',
      signal: AbortSignal.timeout(10000),
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
    });
    if (!res.ok) return { alive: false, status: res.status };

    const getRes = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(10000),
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
    });
    const html = await getRes.text();
    const lower = html.toLowerCase();

    const parked = [
      'this domain is for sale', 'domain has been parked', 'buy this domain',
      'coming soon', 'under construction', 'default web site page',
      '404 not found', 'error 404', 'godaddy parked', 'sedo',
      'this account has been suspended', 'site temporarily unavailable',
    ].some(s => lower.includes(s));

    const thin = html.length < 3000;

    return { alive: true, status: getRes.status, parked, thin, contentLength: html.length };
  } catch (e) {
    return { alive: false, error: e.message };
  }
}

// ─── Scoring ──────────────────────────────────────────────────────

function scoreLead(lead) {
  let score = 0;
  const flags = [];

  if (!lead.website || isFacebookPage(lead.website)) {
    score += 12;
    flags.push('NO_WEBSITE (+12)');
  }
  if (lead._websiteDead) {
    score += 10;
    flags.push('DEAD_WEBSITE (+10)');
  }
  if (lead._websiteParked) {
    score += 9;
    flags.push('PARKED_DOMAIN (+9)');
  }
  if (lead._websiteThin) {
    score += 6;
    flags.push('THIN_SITE (+6)');
  }
  if (lead.phone) {
    score += 2;
    flags.push('HAS_PHONE (+2)');
  }

  return { score: Math.min(score, 30), flags };
}

// ─── Commands ──────────────────────────────────────────────────────

async function cmdHunt(trade, location, maxResults = 20) {
  getApiKey(); // Validate early

  const queries = buildQueries(trade, location);
  log(`Hunting: "${trade} in ${location}" (${queries.length} search strategies)`, 'ok');

  // Step 1: Collect URLs from Brave Search
  const allResults = [];
  const seenUrls = new Set();

  for (let i = 0; i < queries.length; i++) {
    const q = queries[i];
    log(`[${i + 1}/${queries.length}] ${q}`, 'info');

    try {
      const results = await braveSearch(q, 20);
      for (const r of results) {
        const domain = normalizeUrl(r.url);
        if (!seenUrls.has(domain)) {
          seenUrls.add(domain);
          allResults.push({
            name: r.title.replace(/\s*[-|–].*$/m, '').trim().slice(0, 80) || domain,
            url: r.url,
            website: isBusinessSite(r.url) ? r.url : (isFacebookPage(r.url) ? '' : ''),
            snippet: r.snippet.slice(0, 300),
            source: isFacebookPage(r.url) ? 'Facebook' : isBusinessSite(r.url) ? 'Web' : normalizeUrl(r.url),
          });
        }
      }
      log(`  → ${results.length} results (${seenUrls.size} unique)`, 'info');
    } catch (e) {
      log(`  → Failed: ${e.message}`, 'warn');
    }
    await sleep(300);
  }

  // Step 2: Extract phones from snippets
  for (const r of allResults) {
    const phoneMatch = (r.snippet).match(/(?:\+61\s?|0)[2-8]\s?\d{4}\s?\d{4}/);
    if (phoneMatch) r.phone = phoneMatch[0].trim();
  }

  // Step 3: Filter to business leads
  const businessLeads = allResults.filter(r => r.website || isFacebookPage(r.url) || r.phone);
  log(`Business leads: ${businessLeads.length} / ${allResults.length} total`, 'info');

  if (businessLeads.length === 0) {
    log('No leads found. Try a different trade or location.', 'warn');
    return;
  }

  // Step 4: Check websites
  const withSites = businessLeads.filter(l => l.website);
  log(`Checking ${withSites.length} websites...`, 'info');

  for (const lead of withSites) {
    const check = await checkWebsite(lead.website);
    lead._websiteDead = !check.alive;
    lead._websiteParked = check.parked || false;
    lead._websiteThin = check.thin || false;
    lead._contentLength = check.contentLength || 0;

    if (!check.alive) log(`  ❌ ${lead.name}: DEAD`, 'warn');
    else if (check.parked) log(`  🅿️  ${lead.name}: PARKED`, 'warn');
    else if (check.thin) log(`  📄 ${lead.name}: thin (${check.contentLength} chars)`, 'info');

    await sleep(500);
  }

  // Step 5: Score and sort
  const scored = businessLeads.map(lead => {
    const { score, flags } = scoreLead(lead);
    return { ...lead, _score: score, _flags: flags };
  }).sort((a, b) => b._score - a._score)
    .slice(0, maxResults);

  // Step 6: Save + display
  const timestamp = new Date().toISOString().slice(0, 19).replace(/[:-]/g, '');
  const sessionFile = `hunt_${trade}_${timestamp}.json`;
  saveJSON(sessionFile, {
    query: `${trade} in ${location}`, trade, location,
    timestamp: new Date().toISOString(),
    totalResults: allResults.length,
    businessLeads: businessLeads.length,
    results: scored,
  });

  console.log('\n' + '═'.repeat(110));
  console.log(`  HUNT RESULTS: ${trade} in ${location}`);
  console.log(`  ${scored.length} leads from ${allResults.length} search results`);
  console.log('═'.repeat(110));
  console.log(
    '#'.padEnd(4) + 'BUSINESS'.padEnd(35) + 'PHONE'.padEnd(16) +
    'WEBSITE'.padEnd(30) + 'STATUS'.padEnd(12) + 'SCORE'
  );
  console.log('─'.repeat(110));

  for (let i = 0; i < scored.length; i++) {
    const b = scored[i];
    const name = b.name.slice(0, 33);
    const phone = (b.phone || '—').slice(0, 14);
    let web = '⚠️  NONE';
    let status = '';
    if (b.website) {
      web = normalizeUrl(b.website).slice(0, 28);
      status = b._websiteDead ? 'DEAD' : b._websiteParked ? 'PARKED' : b._websiteThin ? 'THIN' : 'OK';
    } else {
      status = 'NO SITE';
    }
    const score = `${b._score}/30`;
    const color = b._score >= 12 ? '\x1b[32m' : b._score >= 8 ? '\x1b[33m' : '\x1b[90m';

    console.log(
      `${String(i + 1).padEnd(4)}` + `${name.padEnd(35)}` +
      `${phone.padEnd(16)}` + `${web.padEnd(30)}` +
      `${status.padEnd(12)}` + `${color}${score}\x1b[0m`
    );
  }

  const hot = scored.filter(b => b._score >= 12);
  if (hot.length > 0) {
    console.log('\n\x1b[1;32m🔥 HOT LEADS (12+/30):\x1b[0m');
    hot.forEach(b => {
      console.log(`  • ${b.name} — ${b._score}/30`);
      console.log(`    ${b._flags.join(', ')}`);
      if (b.phone) console.log(`    Phone: ${b.phone}`);
      if (b.website) console.log(`    Web: ${b.website} ${b._websiteDead ? '(DEAD)' : b._websiteParked ? '(PARKED)' : ''}`);
      console.log('');
    });
  }

  const dead = scored.filter(b => b._websiteDead || b._websiteParked);
  if (dead.length > 0) {
    console.log(`\n\x1b[31m💀 DEAD/PARKED (${dead.length}):\x1b[0m`);
    dead.forEach(b => console.log(`  • ${b.name} — ${b.website}`));
  }

  const fbOnly = scored.filter(b => !b.website && isFacebookPage(b.url));
  if (fbOnly.length > 0) {
    console.log(`\n\x1b[33m📱 FACEBOOK ONLY (${fbOnly.length}):\x1b[0m`);
    fbOnly.forEach(b => console.log(`  • ${b.name} — ${b.phone || 'No phone'}`));
  }

  console.log(`\nSaved: data/${sessionFile}`);
  return scored;
}

async function cmdResearch(url) {
  log(`Researching: ${url}`, 'info');
  const siteCheck = await checkWebsite(url);

  let content = '';
  if (siteCheck.alive) {
    try {
      const res = await fetch(url, {
        method: 'GET',
        redirect: 'follow',
        signal: AbortSignal.timeout(10000),
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
      });
      content = await res.text();
    } catch {}
  }

  const phones = [...new Set(content.match(/(?:\+61\s?|0)[2-8]\s?\d{4}\s?\d{4}/g) || [])];
  const emails = [...new Set(content.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-z]{2,}/g) || [])];
  const socials = {
    facebook: [...new Set(content.match(/facebook\.com\/[\w.-]+/gi) || [])].slice(0, 3),
    instagram: [...new Set(content.match(/instagram\.com\/[\w.-]+/gi) || [])].slice(0, 3),
  };

  console.log('\n' + '═'.repeat(60));
  console.log(`  RESEARCH: ${url}`);
  console.log('═'.repeat(60));
  console.log(`  Status:    ${siteCheck.alive ? 'ALIVE' : 'DEAD'} ${siteCheck.parked ? '(PARKED)' : ''}`);
  console.log(`  Size:      ${(siteCheck.contentLength || 0).toLocaleString()} chars`);
  console.log(`  Phones:    ${phones.join(', ') || 'None'}`);
  console.log(`  Emails:    ${emails.join(', ') || 'None'}`);
  console.log(`  Facebook:  ${socials.facebook.join(', ') || 'None'}`);
  console.log(`  Instagram: ${socials.instagram.join(', ') || 'None'}`);

  let ls = 0; const lf = [];
  if (!siteCheck.alive) { ls += 8; lf.push('DEAD'); }
  if (siteCheck.parked) { ls += 7; lf.push('PARKED'); }
  if (siteCheck.thin) { ls += 3; lf.push('THIN'); }
  console.log(`\n  Lead Score: ${ls}/30 — ${lf.join(', ') || 'Solid site'}`);

  saveJSON(`research_${normalizeUrl(url).replace(/\./g, '_')}.json`, {
    url, timestamp: new Date().toISOString(), phones, emails, socials, siteCheck,
  });
}

function cmdScoreAll() {
  if (!existsSync(DATA_DIR)) { log('No data/', 'warn'); return; }
  const files = readdirSync(DATA_DIR).filter(f => f.startsWith('hunt_') && f.endsWith('.json'));
  if (!files.length) { log('No hunts found', 'warn'); return; }

  let total = 0, hot = 0, dead = 0;
  files.forEach(file => {
    const data = loadJSON(file);
    if (!data?.results) return;
    data.results.forEach(r => {
      const { score, flags } = scoreLead(r);
      r._score = score; r._flags = flags;
      total++; if (score >= 12) hot++; if (r._websiteDead || r._websiteParked) dead++;
    });
    saveJSON(file, data);
  });
  console.log(`\nRe-scored ${total} leads across ${files.length} sessions`);
  console.log(`Hot (12+/30): ${hot} | Dead/Parked: ${dead}`);
}

// ─── Main ──────────────────────────────────────────────────────────

async function main() {
  const args = parseArgs();
  const command = args._[0];

  console.log('');
  console.log('  ╔══════════════════════════════════════╗');
  console.log('  ║   PRYSMN HUNTER v3.0                 ║');
  console.log('  ║   Brave Search Powered Lead Finder    ║');
  console.log('  ╚══════════════════════════════════════╝');
  console.log('');

  if (!command || command === 'help' || command === '--help') {
    console.log('Commands:\n');
    console.log('  hunt --trade <trade> --location <location> [--max <num>]');
    console.log('  research --url <url>');
    console.log('  score --all\n');
    console.log('Setup:\n');
    console.log('  1. Get free API key: https://brave.com/search/api/');
    console.log('  2. BRAVE_API_KEY=your_key node hunt.mjs hunt --trade "plumber" --location "Blacktown NSW"');
    console.log('\n  Free tier: 2000 queries/month. No credit card.\n');
    return;
  }

  switch (command) {
    case 'hunt':
      if (!args.trade || !args.location) { log('--trade and --location required', 'err'); process.exit(1); }
      await cmdHunt(args.trade, args.location, parseInt(args.max) || 20);
      break;
    case 'research':
      if (!args.url) { log('--url required', 'err'); process.exit(1); }
      await cmdResearch(args.url);
      break;
    case 'score':
      cmdScoreAll();
      break;
    default:
      log(`Unknown: ${command}`, 'err');
      process.exit(1);
  }
}

main().catch(e => { log(`Fatal: ${e.message}`, 'err'); process.exit(1); });
