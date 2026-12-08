import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createDatabase, seedDemoData } from '../db/database.js';
import { createApp } from '../app.js';
import { processScheduledPostsAndReminders } from '../services/scheduledPosts.js';

let db;
let server;
let baseUrl;
let token;
let postId;

test.before(async () => {
  db = createDatabase(':memory:');
  await seedDemoData(db);
  const app = createApp(db, { isProduction: false });
  await new Promise((resolve) => {
    server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });

  const reg = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'pollreply@boo.test',
      phone: '+2348099988877',
      role: 'client',
      displayAlias: 'PollTester',
      username: 'poll_tester_1',
      password: 'StrongPassword2026!',
      city: 'Lagos',
      dob: '1995-05-15',
    }),
  });
  const regData = await reg.json();
  assert.equal(reg.status, 201, JSON.stringify(regData));
  token = regData.token;

  const postRes = await fetch(`${baseUrl}/api/posts`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ content: 'Parent post for comment polls and scheduled replies' }),
  });
  const postData = await postRes.json();
  assert.equal(postRes.status, 201);
  postId = postData.post?.id || postData.id;
  assert.ok(postId, JSON.stringify(postData));
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

test('comment polls can be created, fetched, and voted on', async () => {
  const createRes = await fetch(`${baseUrl}/api/posts/${postId}/comments`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      content: 'Which option wins?',
      poll: {
        options: [{ label: 'Alpha' }, { label: 'Beta' }],
        durationHours: 24,
      },
    }),
  });
  const createData = await createRes.json();
  assert.equal(createRes.status, 201);
  assert.ok(createData.comment?.poll);
  assert.equal(createData.comment.poll.options.length, 2);
  const commentId = createData.comment.id;

  const voteRes = await fetch(`${baseUrl}/api/comments/${commentId}/vote`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ optionId: 'opt_1' }),
  });
  const voteData = await voteRes.json();
  assert.equal(voteRes.status, 200);
  assert.equal(voteData.poll.total_votes, 1);
  assert.equal(voteData.poll.my_vote, 'opt_1');

  const listRes = await fetch(`${baseUrl}/api/posts/${postId}/comments`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const listData = await listRes.json();
  assert.equal(listRes.status, 200);
  const found = listData.comments.find((c) => c.id === commentId);
  assert.ok(found?.poll);
  assert.equal(found.poll.total_votes, 1);
  assert.equal(found.poll.my_vote, 'opt_1');
});

test('scheduled replies publish as post_comments with comment_polls', async () => {
  const futureTime = new Date(Date.now() + 3600_000).toISOString();
  const schedRes = await fetch(`${baseUrl}/api/drafts`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      status: 'SCHEDULED',
      content: 'Scheduled reply with poll',
      replyToPostId: postId,
      replyToUsername: 'poll_tester_1',
      scheduledFor: futureTime,
      repeatRule: 'once',
      poll: {
        options: ['Yes', 'No'],
        durationHours: 12,
      },
    }),
  });
  const schedData = await schedRes.json();
  assert.equal(schedRes.status, 201, JSON.stringify(schedData));
  const draftId = schedData.draft?.id || schedData.id;
  assert.ok(draftId);

  const pastDue = new Date(Date.now() - 60_000).toISOString();
  await db.run('UPDATE post_drafts SET scheduled_for = ? WHERE id = ?', pastDue, draftId);

  const summary = await processScheduledPostsAndReminders(db);
  assert.ok(summary.published >= 1);

  const listRes = await fetch(`${baseUrl}/api/posts/${postId}/comments`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const listData = await listRes.json();
  assert.equal(listRes.status, 200);
  const publishedReply = listData.comments.find((c) => c.content === 'Scheduled reply with poll');
  assert.ok(publishedReply);
  assert.ok(publishedReply.poll);
  assert.equal(publishedReply.poll.options.length, 2);
});
