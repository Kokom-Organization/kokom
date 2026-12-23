import assert from 'node:assert/strict';
import test from 'node:test';
import { createFakeGroupApi } from '../src/features/groups/api.ts';
import { DUMMY_GROUP_IDS, DUMMY_USER_IDS } from '../src/features/groups/dummy-data.ts';
import { GroupApiError } from '../src/features/groups/types.ts';

test('group lifecycle: create, rename, invite, accept, notify, transfer, leave', async () => {
  const api = createFakeGroupApi({ initialUserId: DUMMY_USER_IDS.alice });

  const created = await api.createGroup('Road Trip');
  assert.equal(created.name, 'Road Trip');
  assert.equal(created.ownerId, DUMMY_USER_IDS.alice);

  const renamed = await api.renameGroup(created.id, 'Road Trip 2027');
  assert.equal(renamed.name, 'Road Trip 2027');

  // Owner cannot leave without transferring ownership first.
  await assert.rejects(
    api.leaveGroup(created.id),
    (err) => err instanceof GroupApiError && err.code === 'RULE_VIOLATION',
  );

  // Create invite and have Charlie join.
  const invite = await api.createInvite(created.id, {
    email: 'charlie@kokom.local',
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    maxUses: 2,
  });

  api.setCurrentUser(DUMMY_USER_IDS.charlie);
  const preview = await api.previewInvite(invite.token);
  assert.equal(preview.groupName, 'Road Trip 2027');

  const membership = await api.acceptInvite(invite.token);
  assert.equal(membership.role, 'MEMBER');

  // Duplicate join rejected with CONFLICT.
  await assert.rejects(
    api.acceptInvite(invite.token),
    (err) => err instanceof GroupApiError && err.code === 'CONFLICT',
  );

  // Alice got notified and can transfer ownership to Charlie then leave.
  api.setCurrentUser(DUMMY_USER_IDS.alice);
  const notifs = await api.listNotifications();
  assert.ok(notifs.items.some((n) => n.title === 'New member joined'));
  const marked = await api.markNotificationRead(notifs.items[0].id);
  assert.ok(marked.readAt);

  const transferred = await api.transferOwnership(created.id, DUMMY_USER_IDS.charlie);
  assert.equal(transferred.ownerId, DUMMY_USER_IDS.charlie);

  await api.leaveGroup(created.id);
  await assert.rejects(
    api.getGroup(created.id),
    (err) => err instanceof GroupApiError && err.code === 'FORBIDDEN',
  );
});

test('invite checks block underage, expired, revoked, and unknown tokens', async () => {
  const api = createFakeGroupApi({ initialUserId: DUMMY_USER_IDS.young });

  await assert.rejects(
    api.acceptInvite('goa-join-2026'),
    (err) => err instanceof GroupApiError && err.code === 'RULE_VIOLATION',
  );
  await assert.rejects(
    api.previewInvite('expired-room-link'),
    (err) => err instanceof GroupApiError && err.code === 'RULE_VIOLATION',
  );
  await assert.rejects(
    api.previewInvite('revoked-demo-link'),
    (err) => err instanceof GroupApiError && err.code === 'RULE_VIOLATION',
  );
  await assert.rejects(
    api.previewInvite('does-not-exist'),
    (err) => err instanceof GroupApiError && err.code === 'NOT_FOUND',
  );
});

test('photo album enforces feature.images, MIME type, 10 MB limit, and delete permissions', async () => {
  const api = createFakeGroupApi({ initialUserId: DUMMY_USER_IDS.alice });
  const groupId = DUMMY_GROUP_IDS.goaTrip;

  // Reject > 10 MB.
  await assert.rejects(
    api.requestPhotoUploadUrl(groupId, { mimeType: 'image/jpeg', sizeBytes: 11 * 1_048_576 }),
    (err) => err instanceof GroupApiError && err.code === 'RULE_VIOLATION',
  );

  // Reject non-image MIME type.
  await assert.rejects(
    api.requestPhotoUploadUrl(groupId, { mimeType: 'application/pdf', sizeBytes: 1000 }),
    (err) => err instanceof GroupApiError && err.code === 'VALIDATION_FAILED',
  );

  // Valid presigned upload -> confirm -> download URL -> delete.
  const upload = await api.requestPhotoUploadUrl(groupId, {
    mimeType: 'image/webp',
    sizeBytes: 500_000,
  });
  const photo = await api.confirmPhoto(groupId, {
    objectKey: upload.objectKey,
    mimeType: 'image/webp',
    sizeBytes: 500_000,
  });
  const dl = await api.getPhotoDownloadUrl(photo.id);
  assert.ok(dl.downloadUrl);

  // Non-owner, non-uploader cannot delete Alice's photo.
  api.setCurrentUser(DUMMY_USER_IDS.bob);
  await assert.rejects(
    api.deletePhoto(photo.id),
    (err) => err instanceof GroupApiError && err.code === 'FORBIDDEN',
  );

  // Uploader can delete.
  api.setCurrentUser(DUMMY_USER_IDS.alice);
  await api.deletePhoto(photo.id);

  // Disabled feature.images rejects uploads with FEATURE_DISABLED.
  api.setFeatureImages(false);
  await assert.rejects(
    api.requestPhotoUploadUrl(groupId, { mimeType: 'image/jpeg', sizeBytes: 1000 }),
    (err) => err instanceof GroupApiError && err.code === 'FEATURE_DISABLED',
  );
});

test('admin routes require ADMIN role and disband groups', async () => {
  const api = createFakeGroupApi({ initialUserId: DUMMY_USER_IDS.alice });
  await assert.rejects(
    api.listAdminGroups(),
    (err) => err instanceof GroupApiError && err.code === 'FORBIDDEN',
  );

  api.setCurrentUser(DUMMY_USER_IDS.admin);
  const all = await api.listAdminGroups();
  assert.ok(all.items.length >= 2);

  const disbanded = await api.disbandGroup(DUMMY_GROUP_IDS.goaTrip);
  assert.ok(disbanded.disbandedAt);
});
