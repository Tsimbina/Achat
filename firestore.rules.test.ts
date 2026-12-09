// Security specification test matrix for Firestore Rules (Dirty Dozen)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('firestore.rules enforces default deny, verified email, and immutable audit log', () => {
  const rulesPath = fs.existsSync('firestore.rules') ? 'firestore.rules' : 'DRAFT_firestore.rules';
  const rules = fs.readFileSync(rulesPath, 'utf8');
  assert.match(rules, /allow read, write: if false;/);
  assert.match(rules, /request\.auth\.token\.email_verified == true/);
  assert.match(rules, /match \/journal_audit\/\{auditId\}[\s\S]*allow update, delete: if false;/);
  assert.match(rules, /match \/mouvements_stock\/\{mvtId\}[\s\S]*allow update, delete: if false;/);
  assert.match(rules, /affectedKeys\(\)\.hasOnly/);
});
