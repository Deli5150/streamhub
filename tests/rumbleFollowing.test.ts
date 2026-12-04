import { describe, expect, it } from 'vitest'
import { parseRumbleFollowedChannels, parseRumbleFollowing } from '../src/main/providers/parsers'

// Rumble, late 2026: the pages stopped listing followed channels in their menu (it's drawn in the
// browser now). Follows come from the Followed Channels page, live state from the following API.

const followedPage = `
<section class="followed-channels pt-3"><ol class="followed-channels__list">
  <li class="followed-channel flex items-center" data-id="7864866" data-type="channel">
    <a class="hover:no-underline" href="/c/Asmongold?e9s=src_v1_clr">
      <div class="relative channel__avatar channel__border"><img class="channel__image" src="https://hugh.cdn.rumble.cloud/video/a.jpeg" title="Asmongold"></div>
    </a>
    <div><a href="/c/Asmongold?e9s=src_v1_clr"><span class="line-clamp-2">Asmongold</span></a>
      <div class="followed-channel__followers">110,395 followers</div>
      <div class="followed-channel__description line-clamp-2"><div>Yes</div></div>
    </div>
  </li>
  <li class="followed-channel flex items-center" data-id="282207058" data-type="user">
    <a class="hover:no-underline" href="/user/TheJakeMunroShow?e9s=src_v1_clr">
      <div class="relative channel__avatar"><img class="channel__image" src="https://hugh.cdn.rumble.cloud/video/b.jpeg" title="TheJakeMunroShow"></div>
    </a>
    <div><a href="/user/TheJakeMunroShow?e9s=src_v1_clr"><span class="line-clamp-2">TheJakeMunroShow</span></a></div>
  </li>
</ol></section>`

describe('Rumble Followed Channels page', () => {
  it('lists every followed channel and user with the menu’s ids', () => {
    expect(parseRumbleFollowedChannels(followedPage)).toEqual([
      { displayName: 'Asmongold', id: 'c/asmongold', avatarUrl: 'https://hugh.cdn.rumble.cloud/video/a.jpeg' },
      { displayName: 'TheJakeMunroShow', id: 'user/thejakemunroshow', avatarUrl: 'https://hugh.cdn.rumble.cloud/video/b.jpeg' }
    ])
  })

  it('is empty for a signed-out or other page', () => {
    expect(parseRumbleFollowedChannels('<html><body>Sign in</body></html>')).toEqual([])
  })
})

describe('Rumble following API', () => {
  it('reads channels, users and who is live', () => {
    const res = {
      data: {
        items: [
          { slug: 'WWE', type: 'channel', title: 'WWE', thumb: 'https://x/wwe.jpg', live_video_uri: null, watching_now_count: null },
          { slug: 'Tectone', type: 'channel', title: 'Tectone', thumb: null, live_video_uri: '/v7abcde-live-now.html', watching_now_count: 1234 },
          { slug: 'TheJakeMunroShow', type: 'user', name: 'TheJakeMunroShow' },
          { type: 'channel', title: 'no slug' }
        ],
        has_more: false
      }
    }
    expect(parseRumbleFollowing(res)).toEqual([
      { displayName: 'WWE', id: 'c/wwe', avatarUrl: 'https://x/wwe.jpg' },
      { displayName: 'Tectone', id: 'c/tectone', avatarUrl: undefined, live: { videoPath: '/v7abcde-live-now.html', viewers: 1234 } },
      { displayName: 'TheJakeMunroShow', id: 'user/thejakemunroshow', avatarUrl: undefined }
    ])
  })

  it('takes an absolute live link too', () => {
    const [c] = parseRumbleFollowing({ data: { items: [{ slug: 'A', type: 'channel', live_video_uri: 'https://rumble.com/v1-x.html?e9s=y' }] } })
    expect(c.live?.videoPath).toBe('/v1-x.html')
  })
})
