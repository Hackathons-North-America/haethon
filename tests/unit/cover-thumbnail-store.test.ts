// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

/* UploadThing is stubbed: one of the two files fails the way a rejected
   upload PUT does, with the HTTP error only on the UploadThing error's cause. */
const ut = vi.hoisted(() => ({
  uploadFiles: vi.fn(),
  deleteFiles: vi.fn(async () => ({ success: true })),
}));

vi.mock("@/lib/env", () => ({ env: { UPLOADTHING_TOKEN: "test-token" } }));
vi.mock("uploadthing/server", () => ({
  UTApi: class {
    uploadFiles = ut.uploadFiles;
    deleteFiles = ut.deleteFiles;
  },
  UTFile: class {
    constructor(
      readonly parts: unknown[],
      readonly name: string
    ) {}
  },
}));

const { uploadCoverThumbnailFiles } = await import("@/lib/hackathons/cover-thumbnail-store");

describe("uploadCoverThumbnailFiles", () => {
  it("keeps UploadThing's error, and the HTTP failure under it, as the cause", async () => {
    const httpFailure = new Error("StatusCode: non 2xx status code (429 PUT https://ingest.example/upload)");
    const uploadThingError = Object.assign(new Error("Failed to upload file", { cause: httpFailure }), {
      code: "UPLOAD_FAILED",
    });
    ut.uploadFiles.mockResolvedValueOnce([
      { data: { key: "small-key", ufsUrl: "https://app.ufs.sh/f/small-key" }, error: null },
      { data: null, error: uploadThingError },
    ]);

    const error = await uploadCoverThumbnailFiles([
      { name: "small.webp", bytes: new Uint8Array([1]) },
      { name: "large.webp", bytes: new Uint8Array([2]) },
    ]).catch((thrown: unknown) => thrown);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe("UploadThing upload failed: Failed to upload file");
    expect((error as Error).cause).toBe(uploadThingError);
    expect(((error as Error).cause as Error).cause).toBe(httpFailure);
    // The file that did upload is deleted again (all or nothing).
    expect(ut.deleteFiles).toHaveBeenCalledWith(["small-key"]);
  });
});
