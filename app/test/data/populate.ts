import "temporal-polyfill/global";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ApiClient,
  AuthToken,
  Stream,
  MasterKeyPassword,
  type StreamBlob,
  type StreamEvent,
} from "@biko-jobs/api-client";
import { fakerEN_GB as faker } from "@faker-js/faker";
import { allStatuses, type StreamAction } from "../../src/service-state/persistent/action.ts";
import sharp from "sharp";
import { CryptoContext } from "@biko-jobs/api-client/crypto/context.ts";

type Image = { fullSize: Buffer<ArrayBuffer>; thumbnail: Buffer<ArrayBuffer> };
async function loadImages() {
  const out: Image[] = [];
  for (let i = 1; i <= 5; i++) {
    const fullSize = readFileSync(join(import.meta.dirname, `img${i}.jpg`));
    // Params should match those in make-thumbnail.ts
    const MAX_WIDTH = 400;
    const MAX_HEIGHT = 400;
    const QUALITY = 0.8;
    const sharpImg = sharp(fullSize);
    const meta = await sharpImg.metadata();
    let { width, height } = meta;
    if (width > height) {
      if (width > MAX_WIDTH) {
        height = Math.round((height * MAX_WIDTH) / width);
        width = MAX_WIDTH;
      }
    } else {
      if (height > MAX_HEIGHT) {
        width = Math.round((width * MAX_HEIGHT) / height);
        height = MAX_HEIGHT;
      }
    }
    const thumbnail = Buffer.from(
      await sharpImg
        .autoOrient()
        .resize({ width, height })
        .jpeg({ quality: Math.round(QUALITY * 100) })
        .toBuffer(),
    );
    out.push({ fullSize, thumbnail });
  }
  return out;
}
function randomImage(images: Image[]): Image {
  return images[Math.floor(Math.random() * images.length)]!;
}

function randomJobData(jobStream: Stream, allImages: Image[]) {
  function jobAction(
    action: Extract<StreamAction, { type: "job action" }>["jobAction"],
    timestamp?: Temporal.Instant,
  ): StreamEvent {
    return {
      uuid: crypto.randomUUID(),
      stream: jobStream,
      data: {
        version: 3,
        type: "job action",
        timestamp: timestamp ?? Temporal.Instant.from(faker.date.past().toISOString()),
        jobAction: action,
      },
    };
  }
  const images = faker.helpers
    .multiple(() => randomImage(allImages), {
      count: { min: 1, max: 3 },
    })
    .map((image) => ({
      imageBlob: {
        uuid: crypto.randomUUID(),
        data: image.fullSize,
        stream: jobStream,
      } satisfies StreamBlob,
      thumbnailBlob: {
        uuid: crypto.randomUUID(),
        data: image.thumbnail,
        stream: jobStream,
      } satisfies StreamBlob,
    }));
  const events: StreamEvent[] = [
    jobAction(
      {
        type: "upsert job",
        customerName: faker.person.firstName(),
        customerPhoneNumber: faker.phone.number(),
        description: faker.helpers
          .multiple(() => faker.company.buzzPhrase(), { count: { min: 1, max: 5 } })
          .join("\n"),
        images: images.map(({ imageBlob, thumbnailBlob }) => ({
          type: "image/jpeg",
          blobId: imageBlob.uuid,
          thumbnail: {
            type: "image/jpeg",
            blobId: thumbnailBlob.uuid,
          },
        })),
      },
      Temporal.Instant.from(faker.date.recent({ days: { min: 0, max: 7 } }).toISOString()),
    ),
  ];
  const status = faker.helpers.arrayElement(allStatuses);
  if (status !== "triaged") {
    events.push(jobAction({ type: "change job status", status }));
  }
  const blocked = faker.helpers.maybe(() => faker.company.buzzPhrase());
  if (blocked !== undefined) {
    events.push(jobAction({ type: "set job blocked", blocked }));
  }
  if (Math.random() < 0.2) {
    events.push(jobAction({ type: "set job archived", archived: true }));
  }
  return { blobs: images.flatMap((image) => [image.imageBlob, image.thumbnailBlob]), events };
}

async function main() {
  const cryptoContext = await CryptoContext.node();
  try {
    const client = new ApiClient("http://localhost:3000", cryptoContext);
    const mks = await client.listMasterKeys();
    const mkPublic = mks.find((mk) => mk.name === "some name")!;
    const mkPassword = await MasterKeyPassword.init(cryptoContext, mkPublic, "some password");
    const mk = await client.getMasterKeyPair(mkPassword);
    const authToken = await AuthToken.init({
      cryptoContext,
      masterKey: mk,
      expiry: Temporal.Now.instant().add(Temporal.Duration.from({ hours: 1 })),
      permissions: new Set(["create streams", "write stream data"]),
    });
    const streamNames = faker.helpers.multiple(() => crypto.randomUUID(), {
      count: { min: 5, max: 20 },
    });
    const streams = await Promise.all(
      streamNames.map((name) => client.addStream({ name, access: [mk.publicKey] }, authToken)),
    );
    const allImages = await loadImages();
    for (const stream of streams) {
      const { blobs, events } = randomJobData(stream, allImages);
      await Promise.all(blobs.map((blob) => client.putBlob(blob, authToken)));
      for (const event of events) {
        await client.addEvent(event, authToken);
      }
    }
  } finally {
    cryptoContext.close();
  }
}

main().catch(console.error);
