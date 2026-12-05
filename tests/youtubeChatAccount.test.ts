import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/main/net', () => ({ browserUserAgent: () => '', getJson: async () => ({}), sessionFor: () => ({}) }))
vi.mock('../src/main/providers/youtube', () => ({ youtubeAccountChannel: async () => null }))
vi.mock('../src/main/providers/types', () => ({ loginWindow: async () => undefined }))

const { chatAccountMismatch, readAccountMenu, isYouTubeSignInUrl } = await import('../src/main/youtubeWeb')

/** youtube.com's account menu (account/account_menu), trimmed to what's read. */
const menu = (handle: string, name: string, channelId: string) => ({
  actions: [
    {
      openPopupAction: {
        popup: {
          multiPageMenuRenderer: {
            header: { activeAccountHeaderRenderer: { accountName: { simpleText: name }, channelHandle: { simpleText: handle } } },
            sections: [
              {
                multiPageMenuSectionRenderer: {
                  items: [{ compactLinkRenderer: { title: { runs: [{ text: 'Your channel' }] }, navigationEndpoint: { browseEndpoint: { browseId: channelId } } } }]
                }
              }
            ]
          }
        }
      }
    }
  ]
})

const me = { id: 'UCaaaaaaaaaaaaaaaaaaaaaa', title: 'Delvison', handle: '@delvison' }

describe("YouTube chat's account", () => {
  it('reads the active account from the account menu', () => {
    const web = readAccountMenu(menu('@delvison', 'Delvison', 'UCaaaaaaaaaaaaaaaaaaaaaa'))
    expect(web?.handle).toBe('@delvison')
    expect(web?.ids.has('UCaaaaaaaaaaaaaaaaaaaaaa')).toBe(true)
    expect(readAccountMenu({})).toBeNull()
  })

  it('is the same account by channel or by @handle', () => {
    expect(chatAccountMismatch(me, readAccountMenu(menu('@delvison', 'D', 'UCaaaaaaaaaaaaaaaaaaaaaa')))).toBeNull()
    expect(chatAccountMismatch(me, readAccountMenu(menu('@Delvison', 'D', 'UCzzzzzzzzzzzzzzzzzzzzzz')))).toBeNull()
  })

  it('names both accounts when chat is signed in as another one', () => {
    const why = chatAccountMismatch(me, readAccountMenu(menu('@someoneelse', 'Someone', 'UCbbbbbbbbbbbbbbbbbbbbbb')))
    expect(why).toContain('@someoneelse')
    expect(why).toContain('@delvison')
  })

  it("doesn't call it another account when either side can't be read", () => {
    expect(chatAccountMismatch(null, readAccountMenu(menu('@x', 'X', 'UCbbbbbbbbbbbbbbbbbbbbbb')))).toBeNull()
    expect(chatAccountMismatch(me, null)).toBeNull()
  })

  it("catches the chat page's own sign-in links", () => {
    expect(isYouTubeSignInUrl('https://accounts.google.com/ServiceLogin?service=youtube')).toBe(true)
    expect(isYouTubeSignInUrl('https://www.youtube.com/signin?next=%2F')).toBe(true)
    expect(isYouTubeSignInUrl('https://www.youtube.com/watch?v=x')).toBe(false)
  })
})
