import { hash, verify, Algorithm } from "@node-rs/argon2";
export const digest = (password: string) =>
  hash(password, {
    algorithm: Algorithm.Argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });
export { verify };
