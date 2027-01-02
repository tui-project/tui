<script setup lang="ts">
const finalStatuses = new Set<Status>([STATUS.SUCCESS, STATUS.PARTIAL_SUCCESS, STATUS.FAIL])
const preview = ref<HTMLDivElement>()

const route = useRoute()
const router = useRouter()
const { data: request, error, pending, execute } = useGetTrackerRequest()
const { formatStatus, getStatusColor, getTrackerUploadStatusColor } = useTrackerRequestStatus()
const { toHtml } = useBbcodeRender()
const { applyImageLoading } = usePreviewImageLoadingState()

void execute(String(route.params.id))

const description = computed(() => request.value?.description.trim() ?? '')
const renderedDescription = computed(() => toHtml(description.value))


watchPostEffect(() => {
    applyImageLoading(preview.value, true, Boolean(renderedDescription.value))
})

const mediaFields = computed(() => {
    const metadata = request.value!.metadata

    return Object.entries({
        Title: metadata.title,
        'Original title': metadata.originalTitle,
        'Media type': MEDIA_TYPE_OPTIONS.find(({ value }) => value === metadata.mediaType)?.label,
        Year: metadata.year,
        Season: metadata.season,
        Episode: metadata.episode,
        'Last episode': metadata.episodeEnd,
        Special: metadata.specialName,
        Source: metadata.source,
        'Release type': metadata.sourceType,
        'Streaming service': SERVICE_OPTIONS.find(({ value }) => value === metadata.service)?.label,
        'Release group': metadata.releaseGroup,
        Edition: metadata.cut,
        Repack: metadata.repack || undefined,
        Proper: metadata.proper || undefined,
        Rerip: metadata.rerip || undefined,
        Hybrid: metadata.hybrid,
        '10-bit H.264': metadata.hi10p,
        'Aspect ratio': metadata.ratio,
        Resolution: metadata.resolution,
        HDR: metadata.hdr,
        'Video codec': metadata.videoCodec,
        'Video bitrate (bps)': metadata.videoBitrate,
        'Audio codec': metadata.audioCodec,
        'Audio channels': metadata.audioChannels,
        'Audio format': metadata.audioMetadata,
        'TrueHD compatibility track': metadata.hasTrueHDCompatibilityTrack,
        'Audio languages': metadata.language?.map(getLanguageDisplayName),
        'Mixed audio languages': metadata.mixedAudioLanguages?.map(getLanguageDisplayName),
        'Original language': metadata.originalLanguage && getLanguageDisplayName(metadata.originalLanguage),
        'English subtitles': metadata.hasEnglishSubs,
        Locale: metadata.locale,
    })
        .map(([label, value]) => ({ label, value: formatMediaValue(value) }))
        .filter(({ value }) => value !== '')
})

const databaseLinks = computed(() => {
    const { mediaType, tmdbId, imdbId, tvdbId } = request.value!.metadata
    return [
        { label: 'TMDb ID', id: tmdbId, href: `https://www.themoviedb.org/${mediaType}/${tmdbId}` },
        { label: 'IMDb ID', id: imdbId, href: `https://www.imdb.com/title/tt${encodeURIComponent(String(imdbId).replace(/^tt/i, ''))}/` },
        { label: 'TVDb ID', id: tvdbId, href: `https://thetvdb.com/dereferrer/series/${tvdbId}` },
    ].filter(({ id }) => id)
})

function goBack() {
    if (router.options.history.state.back) {
        router.back()
        return
    }
    return router.replace('/history')
}

function trackerStatus(tracker: TrackerItem) {
    if (tracker.uploadStatus) return tracker.uploadStatus
    if (request.value!.failedTrackerCodes?.includes(tracker.code)) return UPLOAD_STATUS.FAILED
    return undefined
}

function uploadNotes(tracker: TrackerItem) {
    const notes = []
    if (tracker.titleModified) notes.push('Custom title')
    if (tracker.anonymous) notes.push('Anonymous upload')
    if (tracker.modQueueOptIn) notes.push('Moderator review requested')
    return notes.join(' · ')
}

function uploadFailure(tracker: TrackerItem) {
    return trackerStatus(tracker) === UPLOAD_STATUS.FAILED && tracker.uploadError
}

function formatMediaValue(value: string | number | boolean | string[] | undefined) {
    if (Array.isArray(value)) return value.join(', ')
    if (typeof value === 'boolean') return value ? 'Yes' : 'No'
    return String(value ?? '')
}
</script>

<template>
    <PageContainer>
        <div class="space-y-6">
            <UButton variant="link" color="neutral" icon="i-lucide-arrow-left" class="px-0 cursor-pointer" @click="goBack">Back</UButton>
            <UAlert v-if="error" color="error" variant="soft" title="Unable to load the upload request." description="Please try again in a moment." />

            <div v-else-if="pending" class="space-y-2">
                <USkeleton class="h-20 w-full" />
                <USkeleton class="h-20 w-full" />
                <USkeleton class="h-20 w-full" />
            </div>

            <div v-else-if="request" class="space-y-8">
                <header class="flex flex-wrap items-center justify-between gap-4">
                    <div class="min-w-0">
                        <PageHeader :title="`${request.metadata.title} (${request.metadata.year})`" class="wrap-anywhere" />
                        <UBadge class="mt-2" :color="getStatusColor(request.status)" variant="soft">{{ formatStatus(request.status) }}</UBadge>
                    </div>
                    <UButton v-if="finalStatuses.has(request.status)" :to="{ path: '/upload', query: { source: request.id } }" icon="i-lucide-copy">Clone</UButton>
                </header>
                <section>
                    <h2 class="mb-2 font-medium text-highlighted">Source path</h2>
                    <p class="wrap-anywhere rounded-md border border-default p-3 text-sm text-muted">{{ request.filepath }}</p>
                </section>
                <section>
                    <h2 class="mb-2 font-medium text-highlighted">Tracker releases</h2>
                    <ul class="space-y-3">
                        <li v-for="tracker in request.trackers" :key="tracker.code" :aria-label="tracker.code" class="space-y-3 rounded-lg border border-default p-4 text-sm">
                            <div class="flex flex-wrap items-center gap-2">
                                <h3 class="font-semibold text-highlighted">{{ tracker.code }}</h3>
                                <UBadge :color="getTrackerUploadStatusColor(trackerStatus(tracker))" variant="soft" class="capitalize">
                                    {{ trackerStatus(tracker) ?? (finalStatuses.has(request.status) ? 'Not recorded' : 'Pending') }}
                                </UBadge>
                                <a
                                    v-if="tracker.torrentUrl"
                                    :href="tracker.torrentUrl"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    class="ml-auto inline-flex items-center gap-1 text-primary hover:underline"
                                >
                                    View on {{ tracker.code }}
                                    <UIcon name="i-lucide-external-link" class="size-3.5" aria-hidden="true" />
                                </a>
                            </div>
                            <p class="wrap-anywhere">{{ tracker.title }}</p>
                            <p class="text-muted empty:hidden">{{ uploadNotes(tracker) }}</p>
                            <p v-if="tracker.torrentClientInjected === false" class="text-warning">Could not add the torrent to your client.</p>
                            <p v-if="uploadFailure(tracker)" class="whitespace-pre-wrap wrap-anywhere text-error">
                                {{ tracker.uploadError }}
                            </p>
                        </li>
                    </ul>
                </section>

                <section>
                    <h2 class="mb-2 font-medium text-highlighted">Media details</h2>
                    <dl class="grid grid-cols-2 gap-x-4 gap-y-3 rounded-md border border-default p-3 sm:grid-cols-3 lg:grid-cols-4">
                        <div v-for="field in mediaFields" :key="field.label" class="min-w-0">
                            <dt class="text-xs text-muted">{{ field.label }}</dt>
                            <dd class="wrap-anywhere font-medium">{{ field.value }}</dd>
                        </div>
                        <div v-for="link in databaseLinks" :key="link.label">
                            <dt class="text-xs text-muted">{{ link.label }}</dt>
                            <dd>
                                <a :href="link.href" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 font-medium text-primary hover:underline">
                                    {{ link.id }}
                                    <UIcon name="i-lucide-external-link" class="size-3.5" aria-hidden="true" />
                                </a>
                            </dd>
                        </div>
                    </dl>
                </section>

                <section>
                    <h2 id="upload-description" class="mb-2 font-medium text-highlighted">Upload description</h2>
                    <div role="region" aria-labelledby="upload-description" class="rounded-md border border-default p-3">
                        <!-- eslint-disable vue/no-v-html -->
                        <div v-if="description" ref="preview" class="whitespace-pre-wrap wrap-anywhere" v-html="renderedDescription" />
                        <!-- eslint-enable vue/no-v-html -->
                        <p v-else class="text-muted">No description saved.</p>
                    </div>
                </section>
            </div>
        </div>
    </PageContainer>
</template>
