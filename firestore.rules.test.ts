import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesSource = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
const blueprint = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf8'));

test('firestore.rules enforces global default deny and rules_version 2', () => {
  assert.match(rulesSource, /rules_version = '2';/);
  assert.match(rulesSource, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
});

test('firestore.rules covers every collection declared in firebase-blueprint.json', () => {
  const expectedMatches = [
    'match /users/{userId}',
    'match /examAttempts/{attemptId}',
    'match /sections/{sectionId}',
    'match /questions/{questionId}',
    'match /mistakes/{mistakeId}',
    'match /strategies/{strategyId}',
    'match /dailyActivity/{activityDate}',
    'match /progressSummaries/{summaryId}',
  ];
  for (const snippet of expectedMatches) {
    assert.ok(rulesSource.includes(snippet), `Missing rule block: ${snippet}`);
  }
  assert.equal(Object.keys(blueprint.firestore).length, 8);
});

test('firestore.rules enforces verified owner isolation, no user listing, and terminal locking', () => {
  assert.match(rulesSource, /request\.auth\.token\.email_verified == true/);
  assert.match(rulesSource, /match \/users\/\{userId\}[\s\S]*allow list: if false;/);
  assert.match(rulesSource, /existing\(\)\.analysisStatus != 'completed'/);
  assert.doesNotMatch(rulesSource, /allow read, write: if true/);
  assert.doesNotMatch(rulesSource, /allow list: if isSignedIn\(\);/);
});

test('firestore.rules enforces strict payload keys, ID regex, and temporal integrity', () => {
  assert.match(rulesSource, /isValidId\(/);
  assert.match(rulesSource, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rulesSource, /incoming\(\)\.updatedAt == request\.time/);
  assert.match(rulesSource, /affectedKeys\(\)\.hasOnly\(/);
});
