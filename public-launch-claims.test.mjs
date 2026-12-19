import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
const overrides = readFileSync(new URL('./index-dom-overrides.js', import.meta.url), 'utf8');
const nftHtml = readFileSync(new URL('./nft-integration/index.html', import.meta.url), 'utf8');
const nftJs = readFileSync(new URL('./nft-integration/nft-integration.js', import.meta.url), 'utf8');
const yieldHtml = readFileSync(new URL('./yield-aggregator/index.html', import.meta.url), 'utf8');
const yieldJs = readFileSync(new URL('./yield-aggregator/yield-aggregator.js', import.meta.url), 'utf8');

test('launch copy does not imply staking or canonical DEX trading is live', () => {
  assert.match(html, /AETH Tools & Previews/);
  assert.match(html, /Public staking, canonical DEX trading, guaranteed rewards and live NFT trading are not available or verified/);
  assert.match(html, /No canonical Base liquidity pool exists/);
  assert.match(html, /Do not send funds/);
  assert.match(html, /Can I unstake early\?[\s\S]{0,600}Staking is not live/);
  assert.match(html, /Withdrawal mechanics and rewards are not available or guaranteed/);
  assert.doesNotMatch(html, /After Lock Period: Free unstaking|Before Lock Period: Use "Emergency Withdraw"/);
  assert.doesNotMatch(html, /Can I unstake early\?[\s\S]{0,200}Yes/);
});

test('featured previews disclose missing live functionality', () => {
  assert.match(html, /No live copy-trading or competitions are verified/);
  assert.match(html, /No returns or live strategies are guaranteed/);
  assert.match(html, /Public deposits, rewards, and withdrawals are not live/);
  assert.match(html, /Live trading availability has not been verified/);
  assert.match(html, /This page does not enable trading execution/);
});

test('homepage avoids unverified metrics and throughput promises', () => {
  assert.doesNotMatch(html, /Verified Metrics/);
  assert.match(html, /Illustrative Metrics/);
  assert.doesNotMatch(html, /10,000 TPS|10000 TPS/);
  assert.match(html, /Illustrative estimate only; rewards are not available or guaranteed/);
  assert.match(overrides, /Staking is not live\. Withdrawal mechanics and rewards are not available or guaranteed/);
});

test('NFT marketplace page is labeled as an unverified preview', () => {
  assert.match(nftHtml, /NFT Marketplace Preview/);
  assert.match(nftHtml, /Live trading, minting, and marketplace volume are not available or verified/);
  assert.match(nftHtml, /Displayed figures are illustrative/);
  assert.doesNotMatch(nftHtml, /Discover, trade, and collect unique digital assets/);
  assert.doesNotMatch(nftHtml, /Buy Now/);
  assert.doesNotMatch(nftHtml, /2\.4M|15\.2K|8\.9K/);
  assert.match(nftJs, /NFT marketplace preview loaded/);
  assert.doesNotMatch(nftJs, /Buy Now/);
  assert.match(nftJs, /textContent = 'Sample'/);
});

test('yield aggregator page is labeled as an illustrative preview', () => {
  assert.match(yieldHtml, /DeFi Yield Aggregator Preview/);
  assert.match(yieldHtml, /Live deposits, strategies, and returns are not available or guaranteed/);
  assert.match(yieldHtml, /Figures on this page are illustrative/);
  assert.doesNotMatch(yieldHtml, /Maximize your DeFi yields/);
  assert.doesNotMatch(yieldHtml, /Start earning yield by depositing assets/);
  assert.doesNotMatch(yieldHtml, /Discover and optimize your yield farming opportunities/);
  assert.match(yieldJs, /Illustrative \$\{opp\.apy\.toFixed\(2\)\}% APY/);
  assert.match(yieldJs, /Live yield strategies and returns are not available or guaranteed/);
  assert.match(yieldHtml, /Sample Positions/);
  assert.match(yieldJs, /Illustrative APY/);
  assert.match(yieldJs, /sample \$\$\{\(protocol\.totalTVL \/ 1000000000\)\.toFixed\(1\)\}B/);
});
