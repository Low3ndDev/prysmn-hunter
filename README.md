# Prysmn Hunter v4.0

Lead finder for tradie businesses with bad/no websites.

**Zero API keys. Zero accounts. Zero billing.** Just run it.

## Quick Start

```bash
# 1. Clone
git clone https://github.com/Low3ndDev/prysmn-hunter.git
cd prysmn-hunter

# 2. Run (no setup needed)
node hunt.mjs hunt --trade "plumber" --location "Blacktown NSW"
```

## Commands

```bash
# Find leads
node hunt.mjs hunt --trade "plumber" --location "Blacktown NSW"
node hunt.mjs hunt --trade "electrician" --location "Parramatta NSW" --max 30

# Deep dive on a specific website
node hunt.mjs research --url "https://someplumber.com.au"

# Re-score all saved results
node hunt.mjs score --all
```

## How It Works

1. Searches Bing for businesses matching your trade + location (6 query strategies)
2. Extracts business websites from search results
3. Checks each website: alive, dead, parked domain, or thin/placeholder
4. Scores leads (0-30) — higher = worse website = better lead for Prysmn

## Scoring

| Signal | Points |
|--------|--------|
| No website (Facebook only) | +12 |
| Dead website | +10 |
| Parked domain | +9 |
| Thin site (<3KB) | +6 |
| Has phone number | +2 |

## Results

Results are saved to `data/` as JSON files. Hot leads (12+/30) are highlighted in the terminal output.

## Requirements

- Node.js 18+ (uses built-in `fetch`)
- No npm install needed (zero dependencies)
- Internet connection

## How Meridian Should Use It

1. Open terminal/command prompt
2. `cd prysmn-hunter`
3. Run a hunt for the target trade and suburb
4. Look for 🔥 HOT LEADS in the output
5. For each hot lead, click through to their site to confirm it's bad
6. Reach out with a Prysmn pitch
