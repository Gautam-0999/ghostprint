# Ghostprint

Traces a leaked exam paper back to the centre it came from.

Each exam centre gets its own encrypted copy of a paper. The copies differ in the order of the answer options and carry a hidden code. If a copy leaks, as pasted text or as a photo, Ghostprint ranks which centre's copy it matches and shows who held that copy and when.

Built for the Techfest Campus to Cloud Hackathon (AWS).

## How it works

- **Issue:** one paper goes in, one encrypted copy per centre comes out. Each copy has its own option order and a hidden code (zero-width characters).
- **Lock:** each copy is encrypted with a KMS data key. It only opens after the exam start time, with a per-centre access code.
- **Trace:** a leaked text or photo is read (photos with Textract), the option order is compared with every centre's copy, and the hidden code is checked if it survived.
- **Log:** every issue, open and trace is written to a hash chain in DynamoDB. Changing an old entry breaks the chain.

Endpoints: `POST /issue`, `POST /open`, `POST /trace`, `GET /verify`, and `GET /` for the web page.

## AWS services

Lambda, API Gateway (HTTP API), DynamoDB, S3, KMS and Textract. The stack is defined in `template.yaml` (AWS SAM).

## Run locally

No AWS account is needed. Local mode keeps data in files under `local/data`.

```
npm test
npm run local
```

Then open http://localhost:3000. Photo tracing needs Textract, so it only works when deployed.

## Deploy

```
sam build
sam deploy --guided
```

Use region `ap-southeast-2` (or any region that has all the services above) and choose an `AdminKey` when asked. The admin key is needed to issue real papers and to trace them. The demo on the home page only uses a made-up paper and does not need it.

## Limits

- It gives a lead, not proof. It points to a centre's copy, not a person.
- Retyping a paper removes the hidden code. The option order survives retyping and photos, but heavy rewriting or a poor photo can make it unreadable.
- The log is tamper-evident, not tamper-proof: someone with admin access to the AWS account could rewrite it.
- Offline transfer of papers is not built yet.
- The demo paper and centres are made up. Do not use real exam papers with this prototype.
