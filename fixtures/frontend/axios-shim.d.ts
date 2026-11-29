// Only so editors know the "axios" module exists. The extractor does not read .d.ts files.
declare module "axios" {
  const axios: any;
  export default axios;
}