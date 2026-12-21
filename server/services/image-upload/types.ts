export interface UploadedImage {
    url: string
}

export interface ImageUploadProvider {
    uploadImage(filePath: string): Promise<UploadedImage>
}
