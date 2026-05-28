#!/usr/bin/env node

/**
 * Prysmn Hunter v4.0
 * Finds tradie leads using Bing search + direct fetch.
 *
 * 100% FREE. No API keys. No accounts. No billing. No Z-AI SDK.
 * Just install and run.
 *
 * Usage:
 *   node hunt.mjs hunt --trade "plumber" --location "Blacktown NSW" [--max 20]
 *   node hunt.mjs research --url "https://example.com"
 *   node hunt.mjs score --all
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

// ─── Bing Search (NO API KEY NEEDED) ────────────────────────────

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';

async function bingSearch(query, count = 20) {
  // Bing public search — no API key, no account, no billing.
  // Parses organic results from the HTML page.
  const searchUrl = `https://www.bing.com/search?q=${encodeURIComponent(query)}&setlang=en-CC&cc=AU&count=${count}`;

  const res = await fetch(searchUrl, {
    headers: {
      'User-Agent': UA,
      'Accept': 'text/html,application/xhtml+xml',
      'Accept-Language': 'en-AU,en-GB;q=0.9,en;q=0.8',
    },
    signal: AbortSignal.timeout(20000),
  });

  if (!res.ok) throw new Error(`Bing returned ${res.status}`);

  const html = await res.text();
  const results = [];

  // Bing organic results live in <li class="b_algo"> blocks.
  // URLs are in redirect links: href="https://www.bing.com/ck/a?...&u=a1BASE64..."
  // The base64 URL has a 2-char prefix (like "a1") that we strip.

  const blocks = html.split(/<li[^>]+class="[^"]*b_algo[^"]*"[^>]*>/);

  for (let i = 1; i < blocks.length && results.length < count; i++) {
    const block = blocks[i].split('</li>')[0];

    // Decode real URL from Bing redirect
    const redirectMatch = block.match(/href="(https:\/\/www\.bing\.com\/ck\/a[^"]+)"/);
    if (!redirectMatch) continue;

    let url = '';
    const uMatch = redirectMatch[1].match(/[&?;]u=([a-zA-Z0-9+/=]+)/);
    if (uMatch) {
      try {
        const b64 = uMatch[1].replace(/^[a-z]\d/, ''); // strip prefix like 'a1'
        url = Buffer.from(b64, 'base64').toString('utf-8');
      } catch { continue; }
    }
    if (!url.startsWith('http')) continue;

    // Extract title from <h2>
    const titleMatch = block.match(/<h2[^>]*>([\s\S]*?)<\/h2>/);
    let title = '';
    if (titleMatch) {
      const aMatch = titleMatch[1].match(/>([^<]+)</);
      title = aMatch ? aMatch[1].trim().replace(/^#\d+\s*/, '') : titleMatch[1].replace(/<[^>]*>/g, '').trim();
    }
    if (!title) title = normalizeUrl(url);

    // Extract snippet
    const snippetMatch = block.match(/<p[^>]*>([\s\S]*?)<\/p>/);
    let snippet = '';
    if (snippetMatch) {
      snippet = snippetMatch[1].replace(/<[^>]*>/g, '').trim().slice(0, 500);
    }

    results.push({ title: title.slice(0, 100), url, snippet });
  }

  return results;
}

// ─── Search Strategies ────────────────────────────────────────────

function buildQueries(trade, location) {
  return [
    `${trade} ${location} contact phone`,
    `${trade} ${location} website`,
    `"${trade}" "${location}"`,
    `${trade} ${location} site:facebook.com`,
    `${trade} ${location} site:gumtree.com.au`,
    `${trade} ${location} reviews`,
  ];
}

const SKIP_DOMAINS = [
  'google.com', 'truelocal.com.au', 'yellowpages.com.au', 'hipages.com.au',
  'hotfrog.com.au', 'wix.com', 'wordpress.com', 'squarespace.com',
  'yelp.com', 'foursquare.com', 'instagram.com', 'linkedin.com',
  'localsearch.com.au', 'oneflare.com.au', 'serviceseeking.com.au',
  'trello.com', 'pinterest.com', 'tiktok.com', 'twitter.com',
  'youtube.com', 'reddit.com', 'wikipedia.org', 'gov.au',
  'brave.com', 'angieslist.com', 'homeadvisor.com',
  'duckduckgo.com', 'duck.com',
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
      headers: { 'User-Agent': UA },
    });
    if (!res.ok) return { alive: false, status: res.status };

    const getRes = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(10000),
      headers: { 'User-Agent': UA },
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
  const queries = buildQueries(trade, location);
  log(`Hunting: "${trade} in ${location}" (${queries.length} search strategies)`, 'ok');
  log('Using Bing (free, no API key needed)', 'dim');

  // Step 1: Collect URLs from Bing
  const allResults = [];
  const seenUrls = new Set();

  for (let i = 0; i < queries.length; i++) {
    const q = queries[i];
    log(`[${i + 1}/${queries.length}] ${q}`, 'info');

    try {
      const results = await bingSearch(q, 20);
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
    await sleep(2000); // courtesy delay between searches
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
        headers: { 'User-Agent': UA },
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
  console.log('  ║   PRYSMN HUNTER v4.0                 ║');
  console.log('  ║   Zero API Key Lead Finder            ║');
  console.log('  ║   Powered by Bing Search               ║');
  console.log('  ╚══════════════════════════════════════╝');
  console.log('');

  if (!command || command === 'help' || command === '--help') {
    console.log('Commands:\n');
    console.log('  hunt --trade <trade> --location <location> [--max <num>]');
    console.log('  research --url <url>');
    console.log('  score --all\n');
    console.log('No API key needed. No account needed. No billing. Just run it.\n');
    console.log('Examples:\n');
    console.log('  node hunt.mjs hunt --trade "plumber" --location "Blacktown NSW"');
    console.log('  node hunt.mjs hunt --trade "electrician" --location "Parramatta NSW" --max 30');
    console.log('  node hunt.mjs research --url "https://someplumber.com.au"\n');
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
