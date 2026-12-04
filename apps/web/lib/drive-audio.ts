export type DriveAudioLink = {
  fileId: string;
  playbackUrl: string;
  downloadUrl: string;
  previewUrl: string;
};

export function isGoogleDriveFolderLink(value: string): boolean {
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:"
      && url.hostname === "drive.google.com"
      && /\/folders\/[a-zA-Z0-9_-]+/.test(url.pathname);
  } catch {
    return false;
  }
}

export function parseDriveAudioLink(value: string): DriveAudioLink | null {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }

  if (
    url.protocol !== "https:"
    || !["drive.google.com", "docs.google.com", "drive.usercontent.google.com"].includes(url.hostname)
  ) return null;
  const fileId = url.pathname.match(/\/file\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]+)/)?.[1] ?? url.searchParams.get("id");
  if (!fileId || !/^[a-zA-Z0-9_-]{10,}$/.test(fileId)) return null;

  const downloadUrl = new URL("https://drive.google.com/uc");
  downloadUrl.searchParams.set("export", "download");
  downloadUrl.searchParams.set("id", fileId);
  const previewUrl = new URL(`https://drive.google.com/file/d/${fileId}/preview`);

  return {
    fileId,
    playbackUrl: downloadUrl.toString(),
    downloadUrl: downloadUrl.toString(),
    previewUrl: previewUrl.toString(),
  };
}
