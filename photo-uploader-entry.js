import Cropper from 'cropperjs';
import { isMobile } from 'is-mobile';
import { photoCaptureInfo } from './photo-metadata.js';
import 'cropperjs/dist/cropper.css';

const MAX_SOURCE_PHOTO_BYTES = 25 * 1024 * 1024;
const MAX_PREPARED_PHOTO_BYTES = 900 * 1024;
const NATIVE_CAMERA = isMobile({ tablet: true }) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function jpegFromCanvas(canvas, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob?.type === 'image/jpeg') resolve(blob);
      else reject(new Error('This photo could not be converted to JPEG.'));
    }, 'image/jpeg', quality);
  });
}

async function preparePhoto(cropper) {
  const { width, height } = cropper.getData();
  const units = Math.floor(Math.min(width / 3, height / 4, 300));
  if (units < 1) throw new Error('The crop is too small. Zoom out and try again.');
  const canvas = cropper.getCroppedCanvas({ width: units * 3, height: units * 4, fillColor: '#fff', imageSmoothingQuality: 'high' });
  for (const quality of [0.86, 0.74, 0.6, 0.45]) {
    const blob = await jpegFromCanvas(canvas, quality);
    if (blob.size <= MAX_PREPARED_PHOTO_BYTES) return blob;
  }
  throw new Error('The photo is too large to save. Try a smaller image.');
}

export async function uploadPlantPhoto(draft, plantId) {
  if (!draft) return '';
  if (draft.url) return draft.url;
  const response = await fetch(`/api/photos?plantId=${encodeURIComponent(plantId)}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'image/jpeg', Accept: 'application/json' },
    body: draft.blob,
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.url?.startsWith('/api/photos/plants/')) {
    throw new Error(payload?.error || 'The photo could not be uploaded. Please try again.');
  }
  draft.url = payload.url;
  return draft.url;
}

export function createPlantPhotoEditor(dialog) {
  const frame = dialog.querySelector('.photo-editor__frame');
  const image = frame.querySelector('img');
  const label = frame.querySelector('.photo-editor__label');
  const camera = dialog.querySelector('.photo-editor__camera');
  const video = camera.querySelector('video');
  const take = camera.querySelector('button');
  const controls = dialog.querySelector('.photo-editor__tools');
  const hint = dialog.querySelector('.photo-editor__hint');
  const use = dialog.querySelector('[data-use-photo]');
  const status = dialog.querySelector('[role="status"]');
  let session;
  let cropper;
  let stream;
  let imageUrl;

  function stopCamera() {
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
    video.srcObject = null;
    take.disabled = true;
    camera.hidden = true;
  }

  function close() {
    session = null;
    stopCamera();
    cropper?.destroy();
    cropper = null;
    image.removeAttribute('src');
    if (imageUrl) URL.revokeObjectURL(imageUrl);
    imageUrl = null;
    dialog.close();
  }

  function open(options) {
    session = options;
    label.textContent = options.plantName || 'Plant name';
    frame.hidden = true;
    controls.hidden = true;
    hint.hidden = true;
    use.hidden = true;
    use.disabled = true;
    status.textContent = '';
    dialog.showModal();
  }

  async function showCrop(file, current) {
    stopCamera();
    status.textContent = 'Opening photo…';
    imageUrl = URL.createObjectURL(file);
    image.src = imageUrl;
    try {
      await image.decode();
      if (session !== current) return;
      frame.hidden = false;
      controls.hidden = false;
      hint.hidden = false;
      use.hidden = false;
      const captureInfo = photoCaptureInfo(file);
      cropper = new Cropper(image, {
        aspectRatio: 3 / 4,
        viewMode: 3,
        dragMode: 'move',
        autoCropArea: 1,
        background: false,
        guides: false,
        center: false,
        highlight: false,
        cropBoxMovable: false,
        cropBoxResizable: false,
        toggleDragModeOnDblclick: false,
        minContainerWidth: 0,
        minContainerHeight: 0,
        ready() {
          if (session !== current) return;
          current.captureInfo = captureInfo;
          status.textContent = '';
          use.disabled = false;
          frame.focus();
        },
      });
    } catch {
      if (session !== current) return;
      close();
      current.onError('This photo could not be opened. Try a JPEG, PNG or WebP image.');
    }
  }

  async function openCamera(options) {
    const current = { ...options };
    open(current);
    status.textContent = 'Allow camera access to take a photo.';
    try {
      const cameraStream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
      if (session !== current) {
        cameraStream.getTracks().forEach((track) => track.stop());
        return;
      }
      stream = cameraStream;
      camera.hidden = false;
      video.srcObject = stream;
      await video.play();
      if (session !== current) return;
      take.disabled = false;
      status.textContent = '';
      take.focus();
    } catch {
      if (session !== current) return;
      close();
      current.onError('Could not open the camera. Check camera permissions or choose a file.');
    }
  }

  take.addEventListener('click', async () => {
    const current = session;
    take.disabled = true;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      canvas.getContext('2d').drawImage(video, 0, 0);
      stopCamera();
      const blob = await jpegFromCanvas(canvas, 0.95);
      if (session === current) await showCrop(new File([blob], 'Camera photo.jpg', { type: 'image/jpeg' }), current);
    } catch {
      if (session !== current) return;
      close();
      current.onError('Could not take a photo. Try again or choose a file.');
    }
  });

  controls.addEventListener('click', (event) => {
    if (!cropper || use.disabled) return;
    const action = event.target.closest('button')?.dataset.cropAction;
    if (action === 'rotate') cropper.rotate(90);
    if (action === 'in') cropper.zoom(0.12);
    if (action === 'out') cropper.zoom(-0.12);
    if (action === 'reset') cropper.reset();
  });

  frame.addEventListener('keydown', (event) => {
    if (!cropper || use.disabled) return;
    const direction = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }[event.key];
    if (!direction) return;
    event.preventDefault();
    cropper.move(...direction);
  });

  use.addEventListener('click', async () => {
    const current = session;
    use.disabled = true;
    status.textContent = 'Preparing photo…';
    try {
      const [blob, captureInfo] = await Promise.all([preparePhoto(cropper), current.captureInfo]);
      if (session !== current) return;
      close();
      current.onUse({ blob, captureInfo, url: '' });
    } catch (error) {
      if (session !== current) return;
      status.textContent = error.message;
      use.disabled = false;
    }
  });

  dialog.querySelector('[data-cancel-photo]').addEventListener('click', close);
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    close();
  });

  function connect(picker, getOptions) {
    const [fileInput, cameraInput] = picker.querySelectorAll('input[type="file"]');
    const cameraButton = picker.querySelector('[data-photo-camera]');
    cameraButton.hidden = !NATIVE_CAMERA && !navigator.mediaDevices?.getUserMedia;
    picker.querySelector('[data-photo-file]').addEventListener('click', () => fileInput.click());
    cameraButton.addEventListener('click', () => {
      if (NATIVE_CAMERA) cameraInput.click();
      else {
        const options = getOptions();
        if (options) openCamera(options);
      }
    });
    for (const input of [fileInput, cameraInput]) {
      input.addEventListener('change', () => {
        const file = input.files[0];
        input.value = '';
        const options = getOptions();
        if (!file || !options) return;
        if (file.size > MAX_SOURCE_PHOTO_BYTES) {
          options.onError('Choose a photo smaller than 25 MB.');
          return;
        }
        open(options);
        showCrop(file, options);
      });
    }
  }

  return { connect };
}
