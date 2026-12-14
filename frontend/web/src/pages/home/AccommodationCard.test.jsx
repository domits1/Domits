import fs from "fs";
import path from "path";

describe("AccommodationCard photo arrows", () => {
  test("switches between photos with the arrows that Swiper draws, not with the words prev and next", () => {
    const styles = fs.readFileSync(
      path.join(__dirname, "../../styles/sass/node-modules/swiper/modules/navigation.scss"),
      "utf8"
    );

    expect(styles).not.toMatch(/content:\s*['"](prev|next)['"]/);
    expect(styles).toMatch(/&-prev,[\s\S]*svg\s*\{\s*transform:\s*rotate\(180deg\)/);
  });
});
