# Video editor specification

This file defines the parts that must be the same in every editor. Everything
else is up to you.

## Running the app

- `./setup.sh` must install and build everything. It may use the internet.
- `./start.sh` must start the app, and stop it when the script is stopped.
- Both must work in a fresh copy of this folder on this computer, without
  installing anything outside it.
- The app must listen on the port in the `PORT` environment variable, or 3000 if
  it is not set.
- Store all data in the folder given by the `DATA_DIR` environment variable, or
  `./data` if it is not set. Create the folder if it is missing.
- The app must start with an empty `DATA_DIR`, and must keep everything when it
  is started again with the same one.
- `ffmpeg` and `ffprobe` are on the `PATH`. The finished app must run without an
  internet connection, API keys, or any other separately installed service.
- `/` shows the editor. `/?project={id}` opens that project.

## The API

No login is needed. Requests and responses use JSON unless stated otherwise.
All times are in seconds and may have decimals.

### Media

`POST /api/media?name=holiday.mp4` uploads one file. The request body is the
file itself. Files can be up to 2 GB.

- Returns `201` with the media item.
- Returns `400` if the file is not a video, sound, or image that can be used.

```json
{
  "id": "any unique string",
  "name": "holiday.mp4",
  "type": "video",
  "duration": 12.48,
  "width": 1080,
  "height": 1920,
  "hasAudio": true
}
```

- `type` is `video`, `audio`, or `image`.
- `width` and `height` are the size as people see it, after any rotation stored
  in the file. They are `null` for audio.
- `duration` is `null` for images.

| Request | Returns |
|---|---|
| `GET /api/media` | `200` with `{ "media": [] }`, oldest first |
| `GET /api/media/{id}/file` | the original file, with support for range requests |
| `DELETE /api/media/{id}` | `204`, or `409` if a project uses it |

### Projects

```json
{
  "id": "any unique string",
  "version": 1,
  "name": "My video",
  "width": 1920,
  "height": 1080,
  "fps": 30,
  "clips": [
    { "id": "c1", "mediaId": "...", "start": 0, "in": 2.5, "out": 6,
      "volume": 1, "fadeIn": 0, "fadeOut": 0.5 }
  ],
  "audio": [
    { "id": "a1", "mediaId": "...", "start": 0, "in": 0, "out": 6,
      "volume": 0.3, "fadeIn": 0, "fadeOut": 1 }
  ],
  "titles": [
    { "id": "t1", "text": "Hello", "start": 0.5, "end": 3,
      "x": 0.5, "y": 0.8, "size": 0.1, "color": "#ffffff" }
  ]
}
```

- `start` is the position on the timeline. `in` and `out` are the part of the
  file that is used. For images, `in` is 0 and `out` is how long it is shown.
- `clips` holds videos and images. They must not overlap. A gap is black and
  silent. A clip that does not fill the picture is centred, uncropped, on black.
- `audio` holds sounds, or the sound of a video. These may overlap each other.
- `volume` goes from 0 to 2. Fades change both the picture (from or to black) and
  the sound.
- For titles, `x` and `y` are the centre of the text, as a part of the picture's
  width and height. `size` is the text height as a part of the picture's height.
- The video ends where the last clip, audio, or title ends.

These fields are only the shared base, not the limit of your editor. Add any
fields you need for more, such as extra video tracks, transitions, effects, or
captions. The API must save and return them, and exports must include them. A
project that has only the fields above must still work exactly as described.

| Request | Returns |
|---|---|
| `POST /api/projects` | `201` with the new project. The body has every field above except `id` and `version` |
| `GET /api/projects` | `200` with `{ "projects": [] }`, oldest first |
| `GET /api/projects/{id}` | `200` with the project |
| `PUT /api/projects/{id}` | `200` with the saved project and its `version` raised by 1 |
| `DELETE /api/projects/{id}` | `204` |

- `PUT` sends the whole project with the `version` it is based on. If that is not
  the current version, it returns `409` and changes nothing.
- `POST` and `PUT` return `400` if the project is invalid, for example if it uses
  media that does not exist or a part outside the file.

### Exports

`POST /api/projects/{id}/exports` starts an export and returns `202` right away.
It uses the project exactly as it is at that moment, whatever is changed or
deleted later.

```json
{ "id": "any unique string", "projectId": "...", "status": "queued",
  "progress": 0, "error": null }
```

- `status` is `queued`, `running`, `done`, `failed`, or `cancelled`.
- `progress` goes from 0 to 1 and never goes down while an export runs.
- If the server stops during an export, the export finishes after the next start.

| Request | Returns |
|---|---|
| `GET /api/exports/{id}` | `200` with the export |
| `GET /api/exports/{id}/file` | the finished MP4, or `409` if it is not done |
| `DELETE /api/exports/{id}` | `200` with the cancelled export, or `409` if it has already ended |

The MP4 has H.264 video and AAC sound, with the project's width, height, and
frame rate. Every cut, title, and sound is at most one frame away from its place
on the timeline.

### Errors

Requests for something that does not exist return `404`. Every `400`, `404`, and
`409` response has this body:

```json
{ "error": "A message people can understand" }
```
