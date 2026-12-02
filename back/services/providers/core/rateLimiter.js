'use strict';
// Budget d'appels local par fournisseur et par type d'appel (« bucket »), en mémoire.
//
// Dhru annonce 60 requêtes de statut par 60 secondes, budget partagé entre tous les jetons
// d'un même client : on garde une marge (les adaptateurs déclarent leurs limites).
// Un 429 ou un 503 avec Retry-After bloque le bucket jusqu'à l'échéance indiquée.
//
// Un seul processus Node exécute le worker : un budget en mémoire suffit. Avec plusieurs
// instances du backend, il faudra un stockage partagé (Redis), cf. PLAN_DEVELOPEMENT_PRIORISE §14.3.

/** @typedef {{capacity:number, windowMs:number}} BucketLimit */

class TokenBucket {
  /** @param {BucketLimit} limit */
  constructor(limit, now = Date.now()) {
    this.capacity = Math.max(1, Math.floor(limit.capacity));
    this.windowMs = Math.max(1, Math.floor(limit.windowMs));
    this.tokens = this.capacity;
    this.updatedAt = now;
    this.blockedUntil = 0;
  }

  refill(now) {
    if (now <= this.updatedAt) return;
    const refillPerMs = this.capacity / this.windowMs;
    this.tokens = Math.min(this.capacity, this.tokens + (now - this.updatedAt) * refillPerMs);
    this.updatedAt = now;
  }

  /** @returns {{ok:boolean, waitMs:number}} */
  take(count, now) {
    if (now < this.blockedUntil) return { ok: false, waitMs: this.blockedUntil - now };
    this.refill(now);
    if (this.tokens >= count) {
      this.tokens -= count;
      return { ok: true, waitMs: 0 };
    }
    const refillPerMs = this.capacity / this.windowMs;
    return { ok: false, waitMs: Math.ceil((count - this.tokens) / refillPerMs) };
  }

  block(ms, now) {
    this.blockedUntil = Math.max(this.blockedUntil, now + Math.max(0, ms));
    this.tokens = 0;
    this.updatedAt = now;
  }
}

const DEFAULT_LIMITS = Object.freeze({
  status: { capacity: 50, windowMs: 60_000 },
  placement: { capacity: 30, windowMs: 60_000 },
  account: { capacity: 10, windowMs: 60_000 },
  catalog: { capacity: 6, windowMs: 60_000 },
});

const buckets = new Map();

function keyOf(providerId, bucket) {
  return `${String(providerId)}:${bucket}`;
}

function getBucket(providerId, bucket, limit, now) {
  const effective = limit || DEFAULT_LIMITS[bucket] || DEFAULT_LIMITS.status;
  const key = keyOf(providerId, bucket);
  let current = buckets.get(key);
  if (!current || current.capacity !== Math.floor(effective.capacity) || current.windowMs !== Math.floor(effective.windowMs)) {
    const blockedUntil = current ? current.blockedUntil : 0;
    current = new TokenBucket(effective, now);
    current.blockedUntil = blockedUntil;
    buckets.set(key, current);
  }
  return current;
}

/**
 * Tente de consommer `count` jetons. Ne bloque jamais : renvoie le délai d'attente conseillé.
 * @param {string} providerId
 * @param {string} bucket ex. 'status', 'placement', 'account', 'catalog'
 * @param {BucketLimit} [limit]
 * @param {number} [count=1]
 * @param {number} [now]
 * @returns {{ok:boolean, waitMs:number}}
 */
function tryAcquire(providerId, bucket, limit, count = 1, now = Date.now()) {
  return getBucket(providerId, bucket, limit, now).take(count, now);
}

/** Bloque un bucket (ex. après un 429 avec Retry-After). */
function block(providerId, bucket, ms, now = Date.now()) {
  getBucket(providerId, bucket, undefined, now).block(ms, now);
}

/** Échéance de blocage actuelle d'un bucket (0 si libre). */
function blockedUntil(providerId, bucket) {
  const current = buckets.get(keyOf(providerId, bucket));
  return current ? current.blockedUntil : 0;
}

/** Réinitialise tous les budgets (tests). */
function resetAll() {
  buckets.clear();
}

module.exports = { DEFAULT_LIMITS, TokenBucket, tryAcquire, block, blockedUntil, resetAll };
