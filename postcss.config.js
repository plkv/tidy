import customMedia from "postcss-custom-media";
import globalData from "@csstools/postcss-global-data";
import { fileURLToPath } from "node:url";
export default {
  plugins: [
    globalData({
      files: [
        fileURLToPath(
          new URL("./src/design-system/tokens.css", import.meta.url),
        ),
      ],
    }),
    customMedia(),
  ],
};
