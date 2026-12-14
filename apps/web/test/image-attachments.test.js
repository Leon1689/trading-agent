import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appendImages, chatTurnBody } from '../src/features/chat/image-attachments.ts';

test('image attachments remain explicit per-turn data and require a separate files scope', async () => {
  const bytes = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const images = await appendImages([], [new File([bytes], 'capture.png', { type: 'image/png' })]);
  assert.equal(images.length, 1);
  assert.equal(images[0].mimeType, 'image/png');
  assert.equal(images[0].dataBase64, Buffer.from(bytes).toString('base64'));
  assert.throws(() => chatTurnBody('Describe the image', ['compute'], images), /单独勾选/);
  const body = chatTurnBody(' Describe the image ', ['compute', 'files'], images);
  assert.equal(body.message, 'Describe the image');
  assert.deepEqual(body.allowedScopes, ['compute', 'files']);
  assert.deepEqual(body.attachments, images);
  assert.notEqual(body.attachments, images);
  assert.equal('actor' in body, false);
  assert.equal('confirmationToken' in body, false);
});

test('unsupported files and excess image batches are rejected without partial attachment updates', async () => {
  const image = { name: 'capture.png', mimeType: 'image/png', dataBase64: 'iVBORw0KGgo=' };
  const current = [image];
  await assert.rejects(appendImages(current, [new File(['text'], 'note.txt')]), /对话图片/);
  assert.deepEqual(current, [image]);
  await assert.rejects(
    appendImages([image, image, image, image], [new File(['x'], 'fifth.png')]),
    /最多4张/,
  );
  await assert.rejects(appendImages([], [new File(['gif'], 'image.gif')]), /图片内容/);
  const large = { ...image, dataBase64: 'A'.repeat(13_999_998) };
  await assert.rejects(
    appendImages(
      [large],
      [new File([Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10])], 'another.png')],
    ),
    /总大小/,
  );
});

test('GIF upload preserves original bytes and failed mixed batches leave the current image selection intact', async () => {
  const data = 'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  const file = new File([Buffer.from(data, 'base64')], 'small.GIF', { type: 'image/gif' });
  const images = await appendImages([], [file]);
  assert.equal(images[0].mimeType, 'image/gif');
  assert.equal(images[0].dataBase64, data);
  await assert.rejects(appendImages(images, [file, new File(['forged'], 'wrong.gif')]), /图片内容/);
  assert.equal(images.length, 1);
  assert.throws(() => chatTurnBody('Describe', [], images), /单独勾选/);
});
