# VehicleInfo

Take or upload a photo of a vehicle, read its number plate, and look up the
owner's name, contact number and email address from **your own vehicle registry**.

Works on phones (the **Take photo** button opens the rear camera) and desktops
(upload, drag & drop, or paste an image).

## How it works

1. **Photo in**: camera capture, file upload, drag & drop or clipboard paste.
2. **Plate OCR (in the browser)**: the image is converted to high-contrast
   grayscale and read with [Tesseract.js](https://github.com/naptha/tesseract.js).
   `public/plate.js` pulls plate numbers out of the OCR text, fixes common
   misreads by position (`O`↔`0`, `I`↔`1`, `S`↔`5`, `B`↔`8`…), and handles
   Indian formats (`KA 01 AB 1234`, `DL 3C AF 0001`, `22 BH 1234 AA`) and
   two-line plates. Photos never leave the device.
3. **Confirm**: detected plates appear as chips; you can correct the number by hand.
4. **Owner lookup**: the server returns the owner registered for that plate.

## Where owner data comes from

Owners are added in the **Registry** tab (or via the API), with a checkbox
confirming the owner agreed to their details being shown. This fits a housing
society, office/campus parking, a fleet, a dealership or similar.

The app does **not** pull owner details from government (RTO/Vahan) or other
third-party databases. In most countries owner contact data is protected
personal data, and only authorised parties can access it under the provider's
terms. If you have such access, add it as a source in the
`/api/lookup/:plate` handler in `server.js`.

Safeguards built in:
- Every API call needs an access token (`ACCESS_TOKEN`).
- Every lookup, create, update and delete is written to `data/audit.log`.
- 60 requests per minute per IP.

## Run it

```bash
npm install
ACCESS_TOKEN=choose-a-long-secret npm start
# open http://localhost:3000 → Settings → enter the token
```

If `ACCESS_TOKEN` is not set, a random token is generated and printed at startup.
To use the camera from a phone, serve the app over HTTPS (browsers only allow
camera capture on secure origins); the upload option works either way.

Environment variables: `PORT` (default 3000), `ACCESS_TOKEN`, `DATA_DIR`
(default `./data`, holds `vehicles.json` and `audit.log`).

## API

All endpoints need `Authorization: Bearer <ACCESS_TOKEN>`.

| Method | Path | Description |
|---|---|---|
| GET | `/api/lookup/:plate` | Owner for a plate (any spacing/case) or 404 |
| GET | `/api/vehicles` | List registered vehicles |
| POST | `/api/vehicles` | Add/update `{plate, name, phone, email, vehicle, notes, consent: true}` |
| DELETE | `/api/vehicles/:plate` | Remove a vehicle |

## Tests

```bash
npm test
```

## Tips for better scans

Fill most of the frame with the plate, shoot straight on, avoid glare, and
crop the photo if the plate is small.
