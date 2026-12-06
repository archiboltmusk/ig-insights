import { parseInstagramExportFiles, computeAnalysis, toCsv } from '../src/parser.js';
import { extractZipTextFiles } from '../src/zip.js';

function assert(cond, msg) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

function buildStoredZipBuffer(filename, contentText) {
  const enc = new TextEncoder();
  const nameBytes = enc.encode(filename);
  const dataBytes = enc.encode(contentText);

  const lfhLen = 30 + nameBytes.length;
  const cdLen = 46 + nameBytes.length;
  const totalLen = lfhLen + dataBytes.length + cdLen + 22;
  const buf = new ArrayBuffer(totalLen);
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);

  // Local File Header (method 0 = stored)
  view.setUint32(0, 0x04034b50, true);
  view.setUint16(4, 20, true);
  view.setUint16(8, 0, true);
  view.setUint32(18, dataBytes.length, true);
  view.setUint32(22, dataBytes.length, true);
  view.setUint16(26, nameBytes.length, true);
  bytes.set(nameBytes, 30);
  bytes.set(dataBytes, lfhLen);

  // Central Directory Header
  const cdOffset = lfhLen + dataBytes.length;
  view.setUint32(cdOffset, 0x02014b50, true);
  view.setUint16(cdOffset + 10, 0, true);
  view.setUint32(cdOffset + 20, dataBytes.length, true);
  view.setUint32(cdOffset + 24, dataBytes.length, true);
  view.setUint16(cdOffset + 28, nameBytes.length, true);
  view.setUint32(cdOffset + 42, 0, true);
  bytes.set(nameBytes, cdOffset + 46);

  // EOCD
  const eocdOffset = cdOffset + cdLen;
  view.setUint32(eocdOffset, 0x06054b50, true);
  view.setUint16(eocdOffset + 8, 1, true);
  view.setUint16(eocdOffset + 10, 1, true);
  view.setUint32(eocdOffset + 12, cdLen, true);
  view.setUint32(eocdOffset + 16, cdOffset, true);

  return buf;
}

export async function runParserTests() {
  const results = [];

  // 1. Instagram JSON export (including newer title-only following.json & liked_posts.json)
  const igFiles = [
    {
      name: 'connections/followers_and_following/followers_1.json',
      text: JSON.stringify([
        { string_list_data: [{ href: 'https://www.instagram.com/alice', value: 'alice', timestamp: 1700000100 }] },
        { string_list_data: [{ href: 'https://www.instagram.com/bob', value: 'bob', timestamp: 1700000200 }] },
      ]),
    },
    {
      name: 'connections/followers_and_following/following.json',
      text: JSON.stringify({
        relationships_following: [
          { title: 'alice', string_list_data: [{ href: 'https://www.instagram.com/_u/alice', value: '', timestamp: 1700000100 }] },
          { title: 'charlie', string_list_data: [{ href: 'https://www.instagram.com/_u/charlie', value: '', timestamp: 1700000300 }] },
        ],
      }),
    },
    {
      name: 'your_instagram_activity/likes/liked_posts.json',
      text: JSON.stringify({
        likes_media_likes: [{ title: 'alice' }, { title: 'alice' }, { title: 'bob' }],
      }),
    },
  ];

  const igParsed = parseInstagramExportFiles(igFiles);
  assert(igParsed.platform === 'instagram', 'IG platform detected');
  assert(igParsed.followers.length === 2, 'IG followers count === 2');
  assert(igParsed.following.length === 2, 'IG following count === 2');
  assert(igParsed.topEngaged[0].username === 'alice' && igParsed.topEngaged[0].timestamp === 2, 'Top engaged alice === 2');
  results.push('PASS: Instagram JSON export + liked_posts.json');

  // 2. Analysis & Snapshot Diff
  const prevSnap = {
    followers: [
      { username: 'alice', href: 'https://www.instagram.com/alice/', timestamp: 1700000100 },
      { username: 'dave', href: 'https://www.instagram.com/dave/', timestamp: 1700000050 },
    ],
    following: [],
  };
  const analysis = computeAnalysis(igParsed, prevSnap, []);
  assert(analysis.notFollowingBack.length === 1 && analysis.notFollowingBack[0].username === 'charlie', 'Not following back === charlie');
  assert(analysis.fans.length === 1 && analysis.fans[0].username === 'bob', 'Fans === bob');
  assert(analysis.unfollowedSinceLast.length === 1 && analysis.unfollowedSinceLast[0].username === 'dave', 'Unfollowed === dave');
  assert(analysis.newFollowersSinceLast.length === 1 && analysis.newFollowersSinceLast[0].username === 'bob', 'New follower === bob');
  assert(analysis.followBackRatio === 50, 'Follow-back ratio === 50%');
  results.push('PASS: Snapshot diff & follow-back ratio');

  // 3. TikTok JSON export
  const ttParsed = parseInstagramExportFiles([
    {
      name: 'user_data_tiktok.json',
      text: JSON.stringify({
        Activity: {
          'Follower List': { FansList: [{ UserName: 'tt_fan', Date: '2026-01-10 10:00:00' }] },
          'Following List': { Following: [{ UserName: 'tt_creator', Date: '2026-01-11 10:00:00' }] },
        },
      }),
    },
  ]);
  assert(ttParsed.platform === 'tiktok', 'TikTok platform detected');
  assert(ttParsed.followers[0].username === 'tt_fan', 'TikTok follower parsed');
  results.push('PASS: TikTok JSON export');

  // 4. X / Twitter archive JS export
  const xParsed = parseInstagramExportFiles([
    {
      name: 'data/follower.js',
      text: 'window.YTD.follower.part0 = [{"follower":{"accountId":"999","userLink":"https://x.com/intent/user?user_id=999"}}]',
    },
  ]);
  assert(xParsed.platform === 'x', 'X platform detected');
  assert(xParsed.followers[0].username === 'id_999', 'X follower parsed');
  results.push('PASS: X / Twitter archive JS export');

  // 5. CSV export
  const csv = toCsv([{ username: 'alice', href: 'https://www.instagram.com/alice/', timestamp: 1700000100 }]);
  assert(csv.includes('"alice"') && csv.startsWith('username,profile_url,timestamp_iso'), 'CSV format valid');
  results.push('PASS: CSV export formatting');

  // 6. ZIP reader
  const zipBuf = buildStoredZipBuffer('followers_1.json', '[{"string_list_data":[{"value":"zoe","timestamp":1700000000}]}]');
  const zipFiles = await extractZipTextFiles(zipBuf);
  assert(zipFiles.length === 1 && zipFiles[0].name === 'followers_1.json', 'ZIP reader extracted followers_1.json');
  results.push('PASS: ZIP reader extraction');

  // 7. Instagram HTML export with timestamp
  const htmlParsed = parseInstagramExportFiles([
    {
      name: 'followers_1.html',
      text: '<div><a href="https://www.instagram.com/maya">maya</a></div><div>Nov 10, 2024 10:00 am</div>',
    },
  ]);
  assert(htmlParsed.followers.length === 1 && htmlParsed.followers[0].username === 'maya', 'HTML follower parsed');
  assert(htmlParsed.followers[0].timestamp > 0, 'HTML follower timestamp parsed');
  results.push('PASS: Instagram HTML export + timestamp');

  return results;
}
