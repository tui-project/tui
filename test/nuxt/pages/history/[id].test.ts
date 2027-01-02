import { afterEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport, renderSuspended } from '@nuxt/test-utils/runtime'
import { fireEvent, screen, within } from '@testing-library/vue'
import userEvent from '@testing-library/user-event'
import { nextTick, ref } from 'vue'
import DetailsPage from '../../../../app/pages/history/[id].vue'

const request = ref<Partial<TrackerRequestResponse>>()
const pending = ref(false)
const error = ref<Error | null>(null)
const route = ref({ params: { id: 'upload-1' } })
const fetchDetails = vi.fn()
mockNuxtImport('useRoute', () => () => route.value)
mockNuxtImport('useApiFetch', () => (url: () => string, options: unknown) => {
    expect(options).toMatchObject({ immediate: false, watch: false })
    return { data: request, pending, error, execute: () => fetchDetails(url()) }
})

const BASE_REQUEST = {
    groupId: 'group-1',
    metadata: { title: 'Movie', mediaType: 'movie' as const, year: 2024 } as TrackerRequestResponse['metadata'],
    description: '',
}

describe('upload request', () => {
    afterEach(() => vi.restoreAllMocks())

    it.each(['/', '/history', null])('navigates back with previous route %s', async (previous) => {
        const user = userEvent.setup({ delay: null })
        await renderSuspended(DetailsPage)
        const router = useRouter()
        const state = router.options.history.state
        const originalBack = state.back
        state.back = previous
        const back = vi.spyOn(router, 'back').mockImplementation(() => {})
        const replace = vi.spyOn(router, 'replace').mockResolvedValue(undefined)
        await user.click(screen.getByRole('button', { name: 'Back' }))
        state.back = originalBack
        if (previous) {
            expect(back).toHaveBeenCalledOnce()
            expect(replace).not.toHaveBeenCalled()
        } else {
            expect(replace).toHaveBeenCalledWith('/history')
            expect(back).not.toHaveBeenCalled()
        }
    })

    it.each(['upload-1', 'other/id'])('fetches %s once on page setup', async (id) => {
        route.value.params.id = id
        fetchDetails.mockClear()
        await renderSuspended(DetailsPage)
        expect(fetchDetails.mock.calls).toEqual([[`/api/tracker/requests/${encodeURIComponent(id)}`]])
        route.value.params.id = 'upload-1'
    })

    it('shows loading and unavailable states', async () => {
        pending.value = true
        await renderSuspended(DetailsPage)
        const skeletons = screen.getAllByRole('alert', { name: 'loading' })
        expect(skeletons).toHaveLength(3)
        for (const skeleton of skeletons) {
            expect(skeleton.classList).toContain('h-20')
            expect(skeleton.classList).toContain('w-full')
        }
        expect(fetchDetails).toHaveBeenLastCalledWith('/api/tracker/requests/upload-1')
        pending.value = false
        error.value = new Error('Missing')
        expect(await screen.findByText('Unable to load the upload request.')).toBeTruthy()
        expect(screen.getByText('Please try again in a moment.')).toBeTruthy()
        expect(screen.queryByRole('alert', { name: 'loading' })).toBeNull()
        error.value = null
        await nextTick()
    })
    it.each([
        { status: 'success', cloneHref: '/upload?source=upload-1' },
        { status: 'pending', cloneHref: undefined },
    ] as const)('shows a $status upload request', async ({ status, cloneHref }) => {
        request.value = {
            ...BASE_REQUEST,
            id: 'upload-1',
            filepath: '/media/Movie.mkv',
            status,
            trackers: [{ code: 'ULCX', title: 'Tracker release', titleModified: false, anonymous: false, modQueueOptIn: false }],
        }
        await renderSuspended(DetailsPage)
        expect(screen.getByRole('heading', { level: 1, name: 'Movie (2024)' })).toBeTruthy()
        expect(screen.getByText('/media/Movie.mkv').classList).toContain('border')
        expect(screen.getByText('Tracker release')).toBeTruthy()
        expect(await screen.findByText('No description saved.')).toBeTruthy()
        expect(screen.queryByRole('link', { name: 'Clone' })?.getAttribute('href')).toBe(cloneHref)
    })

    it.each([
        { mediaType: 'movie', imdbId: '0133093', tvdbId: undefined },
        { mediaType: 'tv', imdbId: 'tt0133093', tvdbId: 123 },
    ] as const)('links the saved $mediaType IDs to their database pages', async ({ mediaType, imdbId, tvdbId }) => {
        request.value = {
            ...BASE_REQUEST,
            status: 'success',
            trackers: [],
            metadata: { ...BASE_REQUEST.metadata, mediaType, imdbId, tvdbId, tmdbId: 456 },
        }
        await renderSuspended(DetailsPage)
        const imdb = screen.getByRole('link', { name: imdbId })
        expect(imdb.getAttribute('href')).toBe('https://www.imdb.com/title/tt0133093/')
        expect(imdb.getAttribute('target')).toBe('_blank')
        expect(imdb.getAttribute('rel')).toBe('noopener noreferrer')
        expect(screen.getByRole('link', { name: '456' }).getAttribute('href')).toBe(`https://www.themoviedb.org/${mediaType}/456`)
        if (tvdbId) {
            expect(screen.getByRole('link', { name: '123' }).getAttribute('href')).toBe('https://thetvdb.com/dereferrer/series/123')
        } else {
            expect(screen.queryByText('TVDb ID')).toBeNull()
        }
    })

    it("shows each tracker's settings, upload outcome and client result independently", async () => {
        const defaults = { titleModified: false, anonymous: false, modQueueOptIn: false }
        request.value = {
            ...BASE_REQUEST,
            status: 'partial_success',
            failedTrackerCodes: ['BHD'],
            trackers: [
                {
                    code: 'ATH',
                    title: 'Custom',
                    anonymous: true,
                    titleModified: true,
                    modQueueOptIn: true,
                    uploadStatus: 'success',
                    torrentClientInjected: true,
                    uploadError: 'Old error',
                },
                { ...defaults, code: 'ULCX', title: 'Default', uploadStatus: 'success', torrentClientInjected: false },
                { ...defaults, code: 'BHD', title: 'Rejected', uploadError: 'Duplicate release' },
            ],
        }
        await renderSuspended(DetailsPage)
        const uploaded = within(screen.getByRole('listitem', { name: 'ATH' }))
        expect(uploaded.getByText('success')).toBeTruthy()
        expect(uploaded.getByText('Custom title · Anonymous upload · Moderator review requested')).toBeTruthy()
        expect(uploaded.queryByText(/client/i)).toBeNull()
        expect(uploaded.queryByText('Old error')).toBeNull()
        const clientFailure = within(screen.getByRole('listitem', { name: 'ULCX' }))
        expect(clientFailure.getByText('success')).toBeTruthy()
        expect(clientFailure.getByText('Could not add the torrent to your client.')).toBeTruthy()
        const failed = within(screen.getByRole('listitem', { name: 'BHD' }))
        expect(failed.queryByRole('link')).toBeNull()
        expect(failed.getByText('failed')).toBeTruthy()
        expect(failed.getByText('Duplicate release')).toBeTruthy()
        expect(failed.queryByText(/custom title|anonymous|moderator|client/i)).toBeNull()
        expect(failed.queryByRole('definition')).toBeNull()
    })

    it('tracks image loading when the saved description changes', async () => {
        vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(false)
        request.value = { ...BASE_REQUEST, status: 'success', trackers: [], description: '[img]/first.jpg[/img]' }
        await renderSuspended(DetailsPage)
        const preview = within(screen.getByRole('region', { name: 'Upload description' }))
        const first = preview.getByRole('img')
        expect(first.classList).toContain('animate-pulse')
        await fireEvent.load(first)
        expect(first.classList).not.toContain('animate-pulse')

        request.value.description = '[img]/second.jpg[/img]'
        await nextTick()
        const second = preview.getByRole('img')
        expect(second.classList).toContain('animate-pulse')
        await fireEvent.error(second)
        expect(second.classList).not.toContain('animate-pulse')
    })

    it.each([true, false])('formats saved media values and subtitles availability (%s)', async (hasEnglishSubs) => {
        request.value = {
            ...BASE_REQUEST,
            id: 'upload-1',
            filepath: '/media/Show.mkv',
            status: 'success',
            trackers: [{ code: 'ATH', title: 'Release', torrentUrl: 'https://example.org/release', anonymous: false, titleModified: false, modQueueOptIn: false }],
            metadata: {
                ...BASE_REQUEST.metadata,
                title: 'Show',
                mediaType: 'tv',
                season: 0,
                repack: 1,
                proper: 2,
                rerip: 3,
                service: 'NF',
                language: ['en', 'fr'],
                mixedAudioLanguages: ['ja'],
                originalLanguage: 'en',
                hdr: [],
                hasEnglishSubs,
            },
            description: '[b]Latest release[/b]<a href="javascript:alert(1)">Unsafe link</a>',
        }
        await renderSuspended(DetailsPage)
        expect(screen.getByText('Release')).toBeTruthy()
        const trackerLink = screen.getByRole('link', { name: 'View on ATH' })
        expect(trackerLink.getAttribute('href')).toBe('https://example.org/release')
        expect(trackerLink.getAttribute('target')).toBe('_blank')
        expect(trackerLink.getAttribute('rel')).toBe('noopener noreferrer')
        const description = screen.getByRole('region', { name: 'Upload description' })
        expect(description.classList).toContain('border')
        expect(within(description).getByText('Latest release').classList.contains('font-bold')).toBe(true)
        expect(screen.getByText('TV')).toBeTruthy()
        expect(screen.getByText('0')).toBeTruthy()
        expect(screen.getByText('Netflix')).toBeTruthy()
        expect(screen.getByText('English, French')).toBeTruthy()
        expect(screen.getByText('Japanese')).toBeTruthy()
        expect(screen.getByText('English')).toBeTruthy()
        expect(screen.getByText('English subtitles').nextElementSibling?.textContent).toBe(hasEnglishSubs ? 'Yes' : 'No')
        expect(screen.queryByText('HDR')).toBeNull()
        expect((await screen.findByText('Unsafe link')).getAttribute('href')).toBeNull()
    })
})
