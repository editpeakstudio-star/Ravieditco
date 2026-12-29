import { FormEvent, useEffect, useState } from 'react';
import { ExternalLink, Eye, EyeOff, Loader2, X } from 'lucide-react';
import { PRESET_CATEGORIES, PortfolioVideo, VideoFormData } from '../types/video';
import { getVideoPlatformLabel, isSafeHttpsUrl, parseVideoSource } from '../lib/videoUtils';

interface VideoFormModalProps {
  open: boolean;
  editingVideo: PortfolioVideo | null;
  onClose: () => void;
  onSubmit: (data: VideoFormData) => Promise<void> | void;
}

const EMPTY_FORM: VideoFormData = {
  title: '',
  videoUrl: '',
  thumbnailUrl: '',
  category: 'Real Estate',
  description: '',
  status: 'visible',
};

export function VideoFormModal({ open, editingVideo, onClose, onSubmit }: VideoFormModalProps) {
  const [form, setForm] = useState<VideoFormData>(EMPTY_FORM);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingVideo) {
      setForm({
        title: editingVideo.title,
        videoUrl: editingVideo.videoUrl,
        thumbnailUrl: editingVideo.thumbnailUrl,
        category: editingVideo.category,
        description: editingVideo.description,
        status: editingVideo.status,
      });
    } else {
      setForm(EMPTY_FORM);
    }
    setError('');
    setSaving(false);
  }, [open, editingVideo]);

  if (!open) return null;

  const parsedPreview = isSafeHttpsUrl(form.videoUrl) ? parseVideoSource(form.videoUrl) : null;
  const platformLabel = form.videoUrl.trim() ? getVideoPlatformLabel(form.videoUrl) : '';

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError('');

    if (!form.title.trim()) {
      setError('Video title is required.');
      return;
    }
    if (!form.videoUrl.trim() || !isSafeHttpsUrl(form.videoUrl)) {
      setError('Enter a valid https:// video URL (YouTube, Vimeo, or direct MP4/WebM/MOV link).');
      return;
    }
    if (form.thumbnailUrl.trim() && !isSafeHttpsUrl(form.thumbnailUrl)) {
      setError('Thumbnail URL must start with https://.');
      return;
    }

    setSaving(true);
    try {
      await onSubmit({
        title: form.title.trim(),
        videoUrl: form.videoUrl.trim(),
        thumbnailUrl: form.thumbnailUrl.trim(),
        category: form.category.trim() || 'Edit',
        description: form.description.trim(),
        status: form.status,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save video to Firestore.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 sm:p-4 animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="video-modal-title"
    >
      <div className="w-full sm:max-w-[620px] max-h-[92vh] flex flex-col rounded-t-2xl sm:rounded-xl bg-[#0D1017] border border-[#1E2636] animate-panel-enter">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-[#1E2636] shrink-0">
          <div>
            <h2
              id="video-modal-title"
              className="text-base font-semibold text-white"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {editingVideo ? 'Edit Video' : 'Add Video'}
            </h2>
            <p className="text-xs text-[#8B95A7] mt-0.5">
              {editingVideo
                ? 'Updates sync live to all visitors via Cloud Firestore.'
                : 'Publish via an external HTTPS YouTube, Vimeo, or direct MP4/WebM/MOV URL.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-9 h-9 flex items-center justify-center rounded-lg text-[#8B95A7] hover:text-white hover:bg-[#121722] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="overflow-y-auto px-5 py-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="video-title" className="block text-xs font-medium text-[#8B95A7] mb-1.5">
                Video Title *
              </label>
              <input
                id="video-title"
                type="text"
                maxLength={120}
                value={form.title}
                onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))}
                placeholder="e.g., Luxury Villa Walkthrough"
                className="w-full h-11 rounded-lg bg-[#06070A] border border-[#1E2636] px-3.5 text-sm text-white placeholder:text-[#5C6678] focus:border-[#2F7BFF] focus:outline-none transition-colors"
              />
            </div>

            <div className="sm:col-span-2">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label htmlFor="video-url" className="text-xs font-medium text-[#8B95A7]">
                  Video HTTPS URL *
                </label>
                {platformLabel && (
                  <span className="text-[11px] font-medium text-[#2F7BFF] font-mono">
                    {platformLabel}
                  </span>
                )}
              </div>
              <input
                id="video-url"
                type="url"
                maxLength={2048}
                value={form.videoUrl}
                onChange={(e) => setForm((prev) => ({ ...prev, videoUrl: e.target.value }))}
                placeholder="https://player.vimeo.com/video/... or https://youtube.com/watch?v=..."
                className="w-full h-11 rounded-lg bg-[#06070A] border border-[#1E2636] px-3.5 text-sm text-white placeholder:text-[#5C6678] focus:border-[#2F7BFF] focus:outline-none transition-colors"
              />
              <p className="mt-1.5 text-[11px] text-[#5C6678] leading-relaxed">
                Supports external <span className="text-[#8B95A7]">https://</span> YouTube, Vimeo,
                and direct MP4, WebM, or MOV links. Visible videos appear on the public site
                automatically with no redeployment required.
              </p>
            </div>

            <div>
              <label htmlFor="video-category" className="block text-xs font-medium text-[#8B95A7] mb-1.5">
                Category
              </label>
              <input
                id="video-category"
                list="ravieditco-categories"
                maxLength={60}
                value={form.category}
                onChange={(e) => setForm((prev) => ({ ...prev, category: e.target.value }))}
                placeholder="Real Estate"
                className="w-full h-11 rounded-lg bg-[#06070A] border border-[#1E2636] px-3.5 text-sm text-white placeholder:text-[#5C6678] focus:border-[#2F7BFF] focus:outline-none transition-colors"
              />
              <datalist id="ravieditco-categories">
                {PRESET_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat} />
                ))}
              </datalist>
            </div>

            <div>
              <span className="block text-xs font-medium text-[#8B95A7] mb-1.5">
                Display Status
              </span>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#06070A] border border-[#1E2636] h-11">
                <button
                  type="button"
                  onClick={() => setForm((prev) => ({ ...prev, status: 'visible' }))}
                  className={`rounded-md text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    form.status === 'visible'
                      ? 'bg-[#2F7BFF] text-white'
                      : 'text-[#8B95A7] hover:text-white'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  Visible
                </button>
                <button
                  type="button"
                  onClick={() => setForm((prev) => ({ ...prev, status: 'hidden' }))}
                  className={`rounded-md text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    form.status === 'hidden'
                      ? 'bg-[#1E2636] text-white'
                      : 'text-[#8B95A7] hover:text-white'
                  }`}
                >
                  <EyeOff className="w-3.5 h-3.5" />
                  Hidden
                </button>
              </div>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="video-thumb" className="block text-xs font-medium text-[#8B95A7] mb-1.5">
                Thumbnail Image HTTPS URL <span className="text-[#5C6678]">(optional)</span>
              </label>
              <input
                id="video-thumb"
                type="url"
                maxLength={2048}
                value={form.thumbnailUrl}
                onChange={(e) => setForm((prev) => ({ ...prev, thumbnailUrl: e.target.value }))}
                placeholder="https://example.com/poster.jpg"
                className="w-full h-11 rounded-lg bg-[#06070A] border border-[#1E2636] px-3.5 text-sm text-white placeholder:text-[#5C6678] focus:border-[#2F7BFF] focus:outline-none transition-colors"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="video-desc" className="block text-xs font-medium text-[#8B95A7] mb-1.5">
                Description <span className="text-[#5C6678]">(optional)</span>
              </label>
              <textarea
                id="video-desc"
                rows={3}
                maxLength={600}
                value={form.description}
                onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
                placeholder="Short summary shown beneath the video title on the portfolio."
                className="w-full rounded-lg bg-[#06070A] border border-[#1E2636] px-3.5 py-2.5 text-sm text-white placeholder:text-[#5C6678] focus:border-[#2F7BFF] focus:outline-none transition-colors resize-none"
              />
            </div>
          </div>

          {/* Live Embed Preview */}
          {parsedPreview && (
            <div className="rounded-lg bg-[#06070A] border border-[#1E2636] overflow-hidden">
              <div className="px-3.5 py-2 border-b border-[#1E2636] flex items-center justify-between">
                <span className="text-[11px] font-medium text-[#8B95A7]">Live Preview</span>
                <a
                  href={form.videoUrl.trim()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] text-[#2F7BFF] hover:underline"
                >
                  Open Link <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              <div className="aspect-video bg-black">
                {parsedPreview.kind === 'vimeo' || parsedPreview.kind === 'youtube' ? (
                  <iframe
                    src={parsedPreview.embedUrl}
                    title={form.title || 'Video preview'}
                    className="w-full h-full border-0"
                    allow="autoplay; fullscreen; picture-in-picture"
                    allowFullScreen
                  />
                ) : parsedPreview.kind === 'direct' ? (
                  <video
                    src={parsedPreview.srcUrl}
                    controls
                    playsInline
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-xs text-[#8B95A7] px-4 text-center">
                    External HTTPS video link saved. Visitors will see a thumbnail card linking out.
                  </div>
                )}
              </div>
            </div>
          )}

          {error && (
            <p role="alert" className="text-xs text-red-400">
              {error}
            </p>
          )}

          <div className="pt-2 flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 border-t border-[#1E2636]">
            <button
              type="button"
              onClick={onClose}
              className="h-10 px-4 rounded-lg border border-[#1E2636] text-sm font-medium text-[#D6DCE8] hover:bg-[#121722] transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-10 px-5 rounded-lg bg-[#2F7BFF] hover:bg-[#4A8FFF] disabled:opacity-60 text-sm font-semibold text-white transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {editingVideo ? 'Save Changes' : 'Add Video'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
