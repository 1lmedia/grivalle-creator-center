# Enviador de Criativos Grivalle

One funnel for creators: video file + published post link in a single submission.
First step is ONLY the split (Vitor, 2026-12-22, corrected same night): the
first screen has the two big choice buttons and nothing else, no info fields.
She clicks a button, and the NEXT step (inside the chosen flow) is where she
puts her info (name, WhatsApp compulsory, @handle) together with the links
or the videos. Validation happens when she sends, inside the flow.
Collab authorization (Vitor, 2026-12-22, final call same night: OPTIONAL,
superseding the obligatory version built an hour earlier): a checkbox card in
BOTH flows, right before the send button, titled as optional. The card shows
the authorization text in plain creator words (CONSENT_TEXT_V1 in Code.gs,
mirrored on the page). It never blocks a send, on the page or on the server.
When she checks it, the log row carries collab_consent_at (column K): the
exact moment she accepted, tied to her WhatsApp number, and the v1 text is
what the CRM Collab Consent registry saves verbatim. Unchecked, the column
stays empty and the submission goes through normally.
- "Quero enviar meus videos": a page optimized only for files. Add/remove video
  blocks, each with its own product and file. One log line per video, with its
  Drive link.
- "Quero enviar links das minhas postagens": a page optimized only for links.
  Add/remove link rows, each with its own product. One log line per link
  (logLinkSubmission in Code.gs), drive fields empty, platform auto-detected.
The two flows never mix fields: no link field on the videos page, no file
field on the links page.
All page copy is written for the creator, the user of the page, never for the operator.
No WhatsApp. Zero AI tokens per upload: code files the video in Drive and writes
one line to the log sheet. Muse reads only new log lines and updates the Grivalle CRM
with exactly two things per submission: the Google Drive video link and the social video link.

## Live infrastructure (created 2026-12-22)

- Drive folder: "Enviador de Criativos Grivalle"
  https://drive.google.com/drive/folders/1wvf1PlDrABeAY82DVzjWc89yJ41wM6QR
  Shared with Diogo Morandin (morandindiogo@gmail.com), reader.
  Videos land in a subfolder per month: YYYY-MM.
- Log sheet (inside the folder): "uploads_log - Enviador de Criativos"
  https://docs.google.com/spreadsheets/d/1fa330Ajlv0CSNHbPpW8UCuius4IdOhrEJhd10qOdko0
  Columns: timestamp | whatsapp_id | creator_name | product | platform |
  social_link | drive_file_id | drive_link | file_name | crm_status
  crm_status starts as NEW. After Muse logs a row into the CRM, it flips to LOGGED.

## Files

- Code.gs: Apps Script backend. Validates size (max 45 MB), receives the video in
  chunks, assembles it, names it CODE_handle_PRODUCT_DATE_file, files it in Drive,
  appends the log line.
- Index.html: creator page, Portuguese, mobile first. Fields: name, @handle,
  WhatsApp number (required, it is the creator ID), product (Mag M7 / Creatina Skin), social link (TikTok, Shopee, Instagram, YouTube;
  blank is allowed for raw collab videos), video file, progress bar.
  Identity is the WhatsApp number typed on the form, digits only in the log and in the file name.

## One-time deploy (owner of the Google account only, about 5 minutes)

Google requires the account owner to authorize a script that writes to his Drive.
Nobody else can do this step, and it is done once.

1. Go to script.google.com with the account that owns the Drive folder.
2. New project, name it "Enviador de Criativos Grivalle".
3. Paste Code.gs into Code.gs. Add an HTML file named Index with Index.html content.
4. Run startUpload once from the editor and approve the Drive/Sheets permissions.
5. Deploy > New deployment > Web app. Execute as: Me. Access: Anyone.
6. Copy the Web app URL. That is the creator link. Per creator: URL + ?c=CRM_CODE.

## CRM sync (how each submission lands in the Grivalle CRM)

Muse reads only NEW rows of uploads_log and flips each to LOGGED after writing:
- Video file row: a Conteudos & Ads content item on the creator (matched by
  WhatsApp first) with the Drive link as the asset. Clickable, downloadable
  from Drive, searchable by creator, handle and product.
- Post link row: a posts-registry row (createpost) plus the content item with
  the social link, so the video is findable and clickable from the creator
  record and from Conteudos & Ads.
- GMV code row (platform GMV_CODE, columns L gmv_code and M gmv_validity_days):
  the code becomes the adCodeId of that creator's matching TikTok content item
  in Conteudos & Ads, with its validity noted, ready for GMV Max campaigns. If
  the creator has no video link in the CRM yet, the row stays NEW and is
  flagged for review instead of being attached blindly.

## Limits: the 45 MB cap is gone in v2 (built 2026-12-22)

- The 45 MB cap was never a Drive limit (Drive takes files up to 5 TB). It was
  Apps Script memory: v1 received the video in pieces and assembled it in the
  script, and Apps Script blobs cap around 50 MB.
- v2 removes the assembly: createUploadSession in Code.gs uses the account
  owner's OAuth token to open a Google Drive RESUMABLE upload session, and the
  creator's phone uploads the video in 16 MB parts DIRECTLY to Drive. Apps
  Script never touches the bytes. After the last part, logDirectUpload writes
  the same one log line as v1.
- Cap is now CONFIG.MAX_DIRECT_MB = 300 in Code.gs (change the number, no other
  edit). If the direct path ever fails on a small file, the page falls back to
  the v1 chunked path automatically (45 MB and under).
- Condition: the direct path needs the page served BY the Apps Script web app
  (google.script.run is how the page reads the session URL back). So after the
  one-time deploy, the creator link is the Apps Script Web App URL. The GitHub
  Pages copy stays as the v1 fallback at 45 MB.

Third flow (Vitor, 2026-12-22): GMV code only. The home screen has a third
button, "Quero enviar meu codigo GMV": identity, one product, the code itself
and its validity in days. No video file, no post link in this flow. The GMV
code is the TikTok Shop video authorization (Spark) code used in GMV Max.
