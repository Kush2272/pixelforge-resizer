# Smart Resize

Production-ready npm project to resize images and PDF files from a clean web UI.

## Features

- Upload JPG, PNG, WEBP, or PDF
- Resize images by width/height with quality and format control
- Resize PDFs by scale factor (e.g. 0.8 = 80% size)
- Download output instantly
- Input validation, file-size limits, secure defaults

## Run

```bash
npm install
npm run dev
```

Open: `http://localhost:3000`

## Scripts

- `npm run dev` - start with nodemon
- `npm start` - start production server

## API

- `POST /api/resize`
  - form-data:
    - `file` (required)
    - For images: `width`, `height`, `format`, `quality`
    - For PDFs: `scale`
