import { beforeEach, describe, expect, it, vi } from 'vitest'

const logger = {
    trace: vi.fn(),
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
}
const readBody = vi.fn()
const createError = vi.fn((payload: unknown) => payload)
const setResponseStatus = vi.fn()
const saveTrackerRequest = vi.fn()
const findGenericTorrentCacheByFilepath = vi.fn()
const saveGenericTorrentCache = vi.fn()
const updateTrackerRequestStatus = vi.fn()
const updateTrackerRequestTorrentCreationProgress = vi.fn()
const updateTrackerItem = vi.fn()
const createGenericTorrent = vi.fn()
const createTrackerTorrent = vi.fn()
const getSettings = vi.fn()
const createTrackerService = vi.fn()
const resolveMediaFilePath = vi.fn()
const resolvePathWithinAnyRoot = vi.fn()
const analyzeMediaFileAsText = vi.fn()
const injectTorrent = vi.fn()
const uploadResult = { torrentDownloadUrl: 'https://tracker.example.com/torrent/download/1', torrentUrl: 'https://tracker.example.com/torrents/1' }

beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
    vi.stubGlobal('setResponseStatus', setResponseStatus)
    waitUntilPromise = undefined
    getSettings.mockResolvedValue({ mediaPaths: ['/media'], trackers: [], torrentClients: [] })
    createTrackerService.mockResolvedValue({ upload: vi.fn().mockResolvedValue(uploadResult) })
    resolveMediaFilePath.mockResolvedValue('/media/Movie.2024.1080p.mkv')
    resolvePathWithinAnyRoot.mockImplementation(async (path) => path)
    analyzeMediaFileAsText.mockResolvedValue('mediainfo output')
})

async function loadHandler() {
    vi.doMock('h3', () => ({
        createError,
        readBody,
        setResponseStatus,
    }))
    vi.doMock('../../../../../../server/utils/logger', () => ({
        createLogger: () => logger,
    }))
    vi.doMock('../../../../../../server/repositories/generic-torrent-cache-repository', () => ({
        findGenericTorrentCacheByFilepath,
        saveGenericTorrentCache,
    }))
    vi.doMock('../../../../../../server/repositories/tracker-request-repository', () => ({
        saveTrackerRequest,
        updateTrackerRequestStatus,
        updateTrackerRequestTorrentCreationProgress,
        updateTrackerItem,
    }))
    vi.doMock('../../../../../../server/repositories/settings-repository', () => ({
        getSettings,
    }))
    vi.doMock('../../../../../../server/services/torrent', () => ({
        createGenericTorrent,
        createTrackerTorrent,
    }))
    vi.doMock('../../../../../../server/services/tracker/tracker-factory', () => ({
        createTrackerService,
    }))
    vi.doMock('../../../../../../server/utils/file-system', () => ({
        resolveMediaFilePath,
        resolvePathWithinAnyRoot,
    }))
    vi.doMock('../../../../../../server/services/mediainfo', () => ({
        analyzeMediaFileAsText,
    }))
    vi.doMock('../../../../../../server/services/torrent-client', () => ({
        injectTorrent,
    }))

    const { default: handler } = await import('../../../../../../server/api/tracker/requests/index.post')
    return handler
}

function buildRequest(overrides: Partial<Record<string, unknown>> = {}) {
    return {
        filepath: '/media/Movie.2024.1080p.mkv',
        metadata: {
            releaseGroup: 'GROUP',
            mediaType: 'movie',
            title: 'Movie',
            originalTitle: 'Movie',
            year: 2024,
            season: undefined,
            episode: undefined,
            language: ['English'],
            originalLanguage: 'English',
            sourceType: 'ENCODE',
            source: 'BluRay',
            service: undefined,
            repack: 0,
            proper: 0,
            rerip: 0,
            cut: undefined,
            ratio: undefined,
            hybrid: false,
            hi10p: false,
            resolution: '1080p',
            hdr: [],
            videoCodec: 'H.264',
            videoBitrate: 12_000_000,
            audioCodec: 'DTS-HD MA',
            audioChannels: '5.1',
            audioMetadata: undefined,
            tmdbId: 1,
            imdbId: 'tt1234567',
            tvdbId: undefined,
            hasEnglishSubs: false,
        },
        description: 'Release description',
        trackers: [{ code: 'ULCX', title: 'Movie 2024 1080p BluRay ENCODE H.264 DTS-HD MA 5.1-GROUP', titleModified: false, anonymous: false, modQueueOptIn: false }],
        ...overrides,
    }
}

let waitUntilPromise: Promise<unknown> | undefined

function mockEvent() {
    return {
        waitUntil: (promise: Promise<unknown>) => {
            waitUntilPromise = promise
        },
    } as never
}

async function flushPromises() {
    await waitUntilPromise
}

describe('POST /api/tracker/requests route handler', () => {
    it('rejects invalid request payload', async () => {
        readBody.mockResolvedValue(buildRequest({ filepath: '   ', trackers: [] }))
        const handler = await loadHandler()

        await expect(handler(mockEvent())).rejects.toEqual({
            statusCode: 400,
            message: 'invalid_request',
        })
        expect(logger.warn).toHaveBeenCalled()
    })

    it('rejects upload paths outside configured media roots before saving work', async () => {
        readBody.mockResolvedValue(buildRequest({ filepath: '/outside/movie.mkv' }))
        resolvePathWithinAnyRoot.mockResolvedValue(null)
        const handler = await loadHandler()

        await expect(handler(mockEvent())).rejects.toEqual({ statusCode: 400, message: 'invalid_path' })
        expect(saveTrackerRequest).not.toHaveBeenCalled()
        expect(logger.warn).toHaveBeenCalledWith('Rejected tracker upload request because filepath is outside configured roots.', { filepath: '/outside/movie.mkv' })
    })

    it('accepts valid upload requests', async () => {
        readBody.mockResolvedValue(buildRequest())
        findGenericTorrentCacheByFilepath.mockResolvedValue(null)
        saveTrackerRequest.mockResolvedValue({
            id: 'upload-1',
            ...buildRequest(),
            status: 'pending',
        })
        createGenericTorrent.mockImplementation(async ({ onProgress }: { onProgress: (progressPercent: number) => Promise<void> }) => {
            await onProgress(25)
            await onProgress(100)

            return {
                genericTorrentPath: '/repo/config/torrents/generic-1.torrent',
            }
        })
        const handler = await loadHandler()

        await expect(handler(mockEvent())).resolves.toEqual({
            id: 'upload-1',
            status: 'pending',
        })

        await flushPromises()

        expect(setResponseStatus).toHaveBeenCalledWith(expect.any(Object), 201)
        expect(saveTrackerRequest).toHaveBeenCalledWith({
            id: expect.any(String),
            description: 'Release description',
            filepath: '/media/Movie.2024.1080p.mkv',
            metadata: buildRequest().metadata,
            trackers: [{ code: 'ULCX', title: 'Movie 2024 1080p BluRay ENCODE H.264 DTS-HD MA 5.1-GROUP', titleModified: false, anonymous: false, modQueueOptIn: false }],
            status: 'pending',
        })
        expect(updateTrackerRequestStatus).toHaveBeenNthCalledWith(1, 'upload-1', 'torrent_creation')
        expect(updateTrackerRequestTorrentCreationProgress).toHaveBeenNthCalledWith(1, 'upload-1', 25)
        expect(updateTrackerRequestTorrentCreationProgress).toHaveBeenNthCalledWith(2, 'upload-1', 100)
        expect(saveGenericTorrentCache).toHaveBeenCalledWith({
            filepath: '/media/Movie.2024.1080p.mkv',
            genericTorrentPath: '/repo/config/torrents/generic-1.torrent',
        })
        expect(updateTrackerRequestStatus).toHaveBeenNthCalledWith(2, 'upload-1', 'uploading')
        expect(logger.debug).toHaveBeenCalledWith('Starting to upload torrent to trackers.', {
            id: 'upload-1',
            filepath: '/media/Movie.2024.1080p.mkv',
            trackerCodes: ['ULCX'],
            status: 'uploading',
            genericTorrentPath: '/repo/config/torrents/generic-1.torrent',
            trackerTorrentPaths: {},
        })
    })

    it('reuses a cached generic torrent for matching filepath', async () => {
        readBody.mockResolvedValue(buildRequest())
        findGenericTorrentCacheByFilepath.mockResolvedValue({
            filepath: '/media/Movie.2024.1080p.mkv',
            genericTorrentPath: '/repo/config/torrents/cached.torrent',
        })
        saveTrackerRequest.mockResolvedValue({
            id: 'upload-1',
            ...buildRequest(),
            status: 'pending',
        })
        const handler = await loadHandler()

        await expect(handler(mockEvent())).resolves.toEqual({
            id: 'upload-1',
            status: 'pending',
        })

        await flushPromises()

        expect(createGenericTorrent).not.toHaveBeenCalled()
        expect(saveGenericTorrentCache).not.toHaveBeenCalled()
        expect(updateTrackerRequestTorrentCreationProgress).toHaveBeenCalledWith('upload-1', 100)
        expect(logger.debug).toHaveBeenCalledWith('Reusing cached generic torrent for tracker upload request.', {
            id: 'upload-1',
            filepath: '/media/Movie.2024.1080p.mkv',
            trackerCodes: ['ULCX'],
            genericTorrentPath: '/repo/config/torrents/cached.torrent',
        })
        expect(updateTrackerRequestStatus).toHaveBeenNthCalledWith(1, 'upload-1', 'torrent_creation')
        expect(updateTrackerRequestStatus).toHaveBeenNthCalledWith(2, 'upload-1', 'uploading')
    })

    it('rejects tv metadata without season and tvdbId', async () => {
        readBody.mockResolvedValue(
            buildRequest({
                metadata: {
                    ...buildRequest().metadata,
                    mediaType: 'tv',
                    season: undefined,
                    tvdbId: undefined,
                },
            })
        )
        const handler = await loadHandler()

        await expect(handler(mockEvent())).rejects.toEqual({
            statusCode: 400,
            message: 'invalid_request',
        })
        expect(logger.warn).toHaveBeenCalled()
    })

    it('accepts web metadata without a service', async () => {
        readBody.mockResolvedValue(
            buildRequest({
                metadata: {
                    ...buildRequest().metadata,
                    source: 'Web',
                    service: undefined,
                },
            })
        )
        findGenericTorrentCacheByFilepath.mockResolvedValue(null)
        saveTrackerRequest.mockResolvedValue({
            id: 'upload-1',
            ...buildRequest(),
            status: 'pending',
        })
        createGenericTorrent.mockResolvedValue({
            genericTorrentPath: '/repo/config/torrents/generic-1.torrent',
        })
        const handler = await loadHandler()

        await expect(handler(mockEvent())).resolves.toEqual({ id: 'upload-1', status: 'pending' })
    })

    it('creates tracker-specific torrents when a configured tracker has a passKey', async () => {
        readBody.mockResolvedValue(buildRequest())
        findGenericTorrentCacheByFilepath.mockResolvedValue(null)
        saveTrackerRequest.mockResolvedValue({
            id: 'upload-1',
            ...buildRequest(),
            status: 'pending',
        })
        createGenericTorrent.mockResolvedValue({
            genericTorrentPath: '/repo/config/torrents/generic-1.torrent',
        })
        getSettings.mockResolvedValue({
            trackers: [{ code: 'ULCX', url: 'https://ulcx.example.com', passKey: 'secret123' }],
            torrentClients: [],
        })
        createTrackerTorrent.mockResolvedValue({
            trackerTorrentPath: '/config/tmp/torrents/ULCX/Movie.2024.1080p.torrent',
        })
        const handler = await loadHandler()

        await expect(handler(mockEvent())).resolves.toEqual({ id: 'upload-1', status: 'pending' })
        await flushPromises()

        expect(createTrackerTorrent).toHaveBeenCalledWith({
            genericTorrentPath: '/repo/config/torrents/generic-1.torrent',
            trackerCode: 'ULCX',
            announceUrl: 'https://ulcx.example.com/announce/secret123',
            sourcePath: '/media/Movie.2024.1080p.mkv',
        })
        expect(updateTrackerRequestStatus).toHaveBeenLastCalledWith('upload-1', 'success')
        expect(logger.info).toHaveBeenLastCalledWith('Torrent uploaded successfully.', {
            id: 'upload-1',
            trackerCodes: ['ULCX'],
        })
    })

    it('passes tracker override title and anonymous flag to service.upload', async () => {
        const uploadMock = vi.fn().mockResolvedValue(uploadResult)
        createTrackerService.mockResolvedValue({ upload: uploadMock })
        readBody.mockResolvedValue(buildRequest({ trackers: [{ code: 'ULCX', title: 'Custom Title', titleModified: true, anonymous: true, modQueueOptIn: true }] }))
        findGenericTorrentCacheByFilepath.mockResolvedValue(null)
        saveTrackerRequest.mockResolvedValue({
            id: 'upload-1',
            ...buildRequest(),
            status: 'pending',
        })
        createGenericTorrent.mockResolvedValue({ genericTorrentPath: '/repo/config/torrents/generic-1.torrent' })
        getSettings.mockResolvedValue({
            trackers: [{ code: 'ULCX', url: 'https://ulcx.example.com', passKey: 'secret123' }],
            torrentClients: [],
        })
        createTrackerTorrent.mockResolvedValue({ trackerTorrentPath: '/config/tmp/torrents/ULCX/Movie.torrent' })
        const handler = await loadHandler()

        await handler(mockEvent())
        await flushPromises()

        expect(uploadMock).toHaveBeenCalledWith('/config/tmp/torrents/ULCX/Movie.torrent', expect.any(Object), expect.any(String), expect.any(String), 'Custom Title', {
            anonymous: true,
            modQueueOptIn: true,
        })
    })

    it('passes tracker title and anonymous flag from tracker item to service.upload', async () => {
        const uploadMock = vi.fn().mockResolvedValue(uploadResult)
        createTrackerService.mockResolvedValue({ upload: uploadMock })
        readBody.mockResolvedValue(buildRequest())
        findGenericTorrentCacheByFilepath.mockResolvedValue(null)
        saveTrackerRequest.mockResolvedValue({
            id: 'upload-1',
            ...buildRequest(),
            status: 'pending',
        })
        createGenericTorrent.mockResolvedValue({ genericTorrentPath: '/repo/config/torrents/generic-1.torrent' })
        getSettings.mockResolvedValue({
            trackers: [{ code: 'ULCX', url: 'https://ulcx.example.com', passKey: 'secret123' }],
            torrentClients: [],
        })
        createTrackerTorrent.mockResolvedValue({ trackerTorrentPath: '/config/tmp/torrents/ULCX/Movie.torrent' })
        const handler = await loadHandler()

        await handler(mockEvent())
        await flushPromises()

        expect(uploadMock).toHaveBeenCalledWith(
            '/config/tmp/torrents/ULCX/Movie.torrent',
            expect.any(Object),
            expect.any(String),
            expect.any(String),
            'Movie 2024 1080p BluRay ENCODE H.264 DTS-HD MA 5.1-GROUP',
            { anonymous: false, modQueueOptIn: false }
        )
    })

    it('rejects request with empty trackers array', async () => {
        readBody.mockResolvedValue(buildRequest({ trackers: [] }))
        const handler = await loadHandler()

        await expect(handler(mockEvent())).rejects.toEqual({
            statusCode: 400,
            message: 'invalid_request',
        })
        expect(logger.warn).toHaveBeenCalled()
    })

    it('marks the request as partial_success when some trackers fail', async () => {
        const uploadMock = vi.fn().mockResolvedValueOnce(uploadResult).mockRejectedValueOnce(new Error('upload failed'))
        createTrackerService.mockResolvedValue({ upload: uploadMock })
        readBody.mockResolvedValue(
            buildRequest({
                trackers: [
                    { code: 'ULCX', title: 'Title', titleModified: false, anonymous: false, modQueueOptIn: false },
                    { code: 'ATH', title: 'Title', titleModified: false, anonymous: false, modQueueOptIn: false },
                ],
            })
        )
        findGenericTorrentCacheByFilepath.mockResolvedValue(null)
        saveTrackerRequest.mockResolvedValue({
            id: 'upload-1',
            ...buildRequest(),
            status: 'pending',
        })
        createGenericTorrent.mockResolvedValue({ genericTorrentPath: '/repo/config/torrents/generic-1.torrent' })
        getSettings.mockResolvedValue({
            trackers: [
                { code: 'ULCX', url: 'https://ulcx.example.com', passKey: 'secret' },
                { code: 'ATH', url: 'https://ath.example.com', passKey: 'secret' },
            ],
            torrentClients: [],
        })
        createTrackerTorrent.mockResolvedValue({ trackerTorrentPath: '/config/tmp/torrents/tracker.torrent' })
        analyzeMediaFileAsText.mockResolvedValue('mediainfo output')
        const handler = await loadHandler()

        await handler(mockEvent())
        await flushPromises()
        await flushPromises()

        expect(updateTrackerRequestStatus).toHaveBeenCalledWith('upload-1', 'partial_success', ['ATH'])
        expect(logger.warn).toHaveBeenCalledWith('Torrent upload completed with failures.', {
            id: 'upload-1',
            trackerCodes: ['ULCX', 'ATH'],
            failedTrackerCodes: ['ATH'],
        })
    })

    it('marks the request as failed when all trackers fail to upload', async () => {
        const uploadError = new Error('upload failed')
        const uploadMock = vi.fn().mockRejectedValue(uploadError)
        createTrackerService.mockResolvedValue({ upload: uploadMock })
        readBody.mockResolvedValue(buildRequest())
        findGenericTorrentCacheByFilepath.mockResolvedValue(null)
        saveTrackerRequest.mockResolvedValue({
            id: 'upload-1',
            ...buildRequest(),
            status: 'pending',
        })
        createGenericTorrent.mockResolvedValue({ genericTorrentPath: '/repo/config/torrents/generic-1.torrent' })
        getSettings.mockResolvedValue({
            trackers: [{ code: 'ULCX', url: 'https://ulcx.example.com', passKey: 'secret' }],
            torrentClients: [],
        })
        createTrackerTorrent.mockResolvedValue({ trackerTorrentPath: '/config/tmp/torrents/tracker.torrent' })
        analyzeMediaFileAsText.mockResolvedValue('mediainfo output')
        const handler = await loadHandler()

        await handler(mockEvent())
        await flushPromises()
        await flushPromises()

        expect(updateTrackerRequestStatus).toHaveBeenCalledWith('upload-1', 'fail')
        expect(logger.error).toHaveBeenCalledWith('Torrent upload failed for all trackers.', undefined, {
            id: 'upload-1',
            trackerCodes: ['ULCX'],
        })
        expect(logger.warn).toHaveBeenCalledWith('Failed to upload to tracker.', uploadError, { trackerCode: 'ULCX' })
    })

    it('injects the torrent into the selected torrent client after a successful upload', async () => {
        injectTorrent.mockResolvedValue(true)
        readBody.mockResolvedValue(buildRequest())
        findGenericTorrentCacheByFilepath.mockResolvedValue(null)
        saveTrackerRequest.mockResolvedValue({ id: 'upload-1', ...buildRequest(), status: 'pending' })
        createGenericTorrent.mockResolvedValue({ genericTorrentPath: '/repo/config/torrents/generic-1.torrent' })
        getSettings.mockResolvedValue({
            trackers: [{ code: 'ULCX', url: 'https://ulcx.example.com', passKey: 'secret' }],
            torrentClients: [{ code: 'QUI', name: 'qui', selected: true, url: 'http://localhost:7474', apiKey: 'qui-key' }],
        })
        createTrackerTorrent.mockResolvedValue({ trackerTorrentPath: '/config/tmp/torrents/ULCX/Movie.torrent' })
        const handler = await loadHandler()

        await handler(mockEvent())
        await flushPromises()

        expect(injectTorrent).toHaveBeenCalledWith('https://tracker.example.com/torrent/download/1', {
            code: 'QUI',
            name: 'qui',
            selected: true,
            url: 'http://localhost:7474',
            apiKey: 'qui-key',
        })
        expect(updateTrackerItem).toHaveBeenCalledWith('upload-1', 'ULCX', { torrentClientInjected: true })
    })

    it('logs a warning when torrent client injection fails after a successful upload', async () => {
        injectTorrent.mockResolvedValue(false)
        readBody.mockResolvedValue(buildRequest())
        findGenericTorrentCacheByFilepath.mockResolvedValue(null)
        saveTrackerRequest.mockResolvedValue({ id: 'upload-1', ...buildRequest(), status: 'pending' })
        createGenericTorrent.mockResolvedValue({ genericTorrentPath: '/repo/config/torrents/generic-1.torrent' })
        getSettings.mockResolvedValue({
            trackers: [{ code: 'ULCX', url: 'https://ulcx.example.com', passKey: 'secret' }],
            torrentClients: [{ code: 'QUI', name: 'qui', selected: true, url: 'http://localhost:7474', apiKey: 'qui-key' }],
        })
        createTrackerTorrent.mockResolvedValue({ trackerTorrentPath: '/config/tmp/torrents/ULCX/Movie.torrent' })
        const handler = await loadHandler()

        await handler(mockEvent())
        await flushPromises()

        expect(updateTrackerItem).toHaveBeenCalledWith('upload-1', 'ULCX', { torrentClientInjected: false })
        expect(logger.warn).toHaveBeenCalledWith('Torrent client injection failed after successful tracker upload.', {
            trackerCode: 'ULCX',
            clientCode: 'QUI',
        })
    })

    it('marks the request as failed when torrent creation fails', async () => {
        readBody.mockResolvedValue(buildRequest())
        findGenericTorrentCacheByFilepath.mockResolvedValue(null)
        saveTrackerRequest.mockResolvedValue({
            id: 'upload-1',
            ...buildRequest(),
            status: 'pending',
        })
        const error = new Error('torrent failed')
        createGenericTorrent.mockRejectedValue(error)
        const handler = await loadHandler()

        await expect(handler(mockEvent())).resolves.toEqual({
            id: 'upload-1',
            status: 'pending',
        })

        await flushPromises()

        expect(updateTrackerRequestStatus).toHaveBeenNthCalledWith(1, 'upload-1', 'torrent_creation')
        expect(updateTrackerRequestStatus).toHaveBeenCalledWith('upload-1', 'fail')
        expect(logger.warn).toHaveBeenCalledWith('Failed to process tracker upload request.', error, {
            id: 'upload-1',
            filepath: '/media/Movie.2024.1080p.mkv',
        })
    })
})
