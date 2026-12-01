# Robin V0.1 API

The first local API lets OpenTUI add a track and list saved tracks. The service stores the library on the user's device, and saved tracks are available after restart. [OpenAPI contract](../openapi/robin-v1.yaml)

The CLI starts the Kotlin service on `127.0.0.1` and uses the port assigned at launch. Send the local launch token as `Authorization: Bearer <local-token>` with each request.

## Add a track

```http
POST /api/v1/tracks
Authorization: Bearer <local-token>
Content-Type: application/json
```

Provide a title and artist. Each field must contain a non-whitespace character and have at most 200 characters. The service trims surrounding whitespace before saving.

```json
{
  "title": "Midnight Walk",
  "artist": "North Harbor"
}
```

The service returns `201 Created` with the saved track. It generates the ID and UTC timestamp, and sets the track's favorite state to `false`.

```json
{
  "id": "b99e8df1-3ba3-4b36-9876-09ae09a36410",
  "title": "Midnight Walk",
  "artist": "North Harbor",
  "favorite": false,
  "createdAt": "2026-12-01T10:15:00Z"
}
```

If a creation request times out, refresh the track list before retrying. Each successful creation adds a track with a new ID.

## List saved tracks

```http
GET /api/v1/tracks?limit=50&offset=0
Authorization: Bearer <local-token>
```

| Parameter | Default | Meaning |
| --- | --- | --- |
| `limit` | 50 | Maximum number of tracks to return, from 1 to 100. |
| `offset` | 0 | Number of tracks to skip. |

The service returns `200 OK`, with newest tracks first. For tracks with the same timestamp, it sorts by descending ID. The `total` is the number of tracks in the library before paging.

```json
{
  "items": [
    {
      "id": "b99e8df1-3ba3-4b36-9876-09ae09a36410",
      "title": "Midnight Walk",
      "artist": "North Harbor",
      "favorite": false,
      "createdAt": "2026-12-01T10:15:00Z"
    }
  ],
  "limit": 50,
  "offset": 0,
  "total": 1
}
```

An empty library returns `200 OK` with `items: []` and `total: 0`.

## Errors

The API sends errors as `application/problem+json`. When the service cannot be reached, the CLI reports a connection failure.

| Status | Condition |
| --- | --- |
| `400` | Malformed JSON, invalid track fields, or invalid pagination. |
| `401` | Missing or invalid local launch token. |
| `415` | Track creation received an unsupported content type. |
| `503` | The running service cannot access the library temporarily. |
| `500` | The service encountered an unexpected error. |

A request with a blank title returns a field-specific error.

```json
{
  "type": "urn:robin:problem:invalid-request",
  "title": "Invalid request",
  "status": 400,
  "detail": "Check the supplied fields.",
  "errors": [
    {
      "field": "title",
      "message": "Enter a non-blank title."
    }
  ]
}
```
