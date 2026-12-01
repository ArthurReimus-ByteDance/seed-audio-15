"use client";

import { Download } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useStoredBlob } from "@/hooks/use-blob-url";
import type { DownloadedArtifact } from "@/lib/api/seed-audio";
import { artifactFileName, artifactLabel } from "@/lib/seed-audio/artifacts";
import type { GeneratedArtifact } from "@/lib/seed-audio/schemas";
import type { HistoryArtifact } from "@/stores/history";

function ArtifactLink({ artifact, url }: { artifact: Pick<GeneratedArtifact, "kind" | "format">; url: string }) {
  return (
    <div className={artifact.kind === "video" ? "w-full space-y-2" : undefined}>
      {artifact.kind === "video" ? <video src={url} controls preload="metadata" className="aspect-video w-full rounded-lg bg-black" aria-label="Generated video" /> : null}
      <Button asChild variant="outline" size="sm">
        <a href={url} download={artifactFileName(artifact)}><Download /> {artifactLabel(artifact)}</a>
      </Button>
    </div>
  );
}

function DownloadedFile({ artifact }: { artifact: DownloadedArtifact }) {
  const [localUrl, setLocalUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!artifact.blob) return;
    const url = URL.createObjectURL(artifact.blob);
    let active = true;
    void Promise.resolve().then(() => { if (active) setLocalUrl(url); });
    return () => {
      active = false;
      URL.revokeObjectURL(url);
    };
  }, [artifact.blob]);
  return <ArtifactLink artifact={artifact} url={localUrl ?? artifact.url} />;
}

export function StoredArtifact({ artifact }: { artifact: HistoryArtifact }) {
  const { url, missing, isLoading } = useStoredBlob(artifact.key);
  if (isLoading) return <p className="text-xs text-muted-foreground">Loading {artifactLabel(artifact)}...</p>;
  if (missing) return <p className="text-xs text-muted-foreground">{artifactLabel(artifact)} is no longer stored in this browser.</p>;
  return url ? <ArtifactLink artifact={artifact} url={url} /> : null;
}

export function ArtifactDownloads({ artifacts = [] }: { artifacts?: DownloadedArtifact[] }) {
  if (!artifacts.length) return null;
  return (
    <div className="flex flex-wrap gap-2" aria-label="Additional output downloads">
      {artifacts.map((artifact) => <DownloadedFile key={`${artifact.kind}-${artifact.format}`} artifact={artifact} />)}
    </div>
  );
}
