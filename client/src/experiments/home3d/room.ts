import * as T from "three";
import type { HomeSpace } from "@scrab/shared/home-space";
import { HOME_BACKDROP } from "../../game/homeBackdrop";
import type { HomeSkin } from "./skin";

const FLOOR_TILT = 0.5;

export function paintedRoom(
  homeId: string,
  space: HomeSpace,
  skin: HomeSkin,
): T.Group {
  const group = new T.Group(),
    room = space.data.room;
  const calibration = HOME_BACKDROP[homeId] ?? {
    widthCm: room.width,
    floorTop: 0.46,
  };
  const img = skin.backdrop.image as HTMLImageElement;
  const imageHeight = (calibration.widthCm * img.height) / img.width;
  const half = calibration.widthCm / 2;
  const surface = (points: number[], wall: boolean) => {
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.Float32BufferAttribute(points, 3));
    const uv: number[] = [];
    for (let i = 0; i < points.length; i += 3) {
      const x = points[i]!,
        y = points[i + 1]!,
        z = points[i + 2]!;
      uv.push(
        0.5 + x / calibration.widthCm,
        1 -
          calibration.floorTop +
          (wall ? y : -(z + room.depth / 2) * FLOOR_TILT) / imageHeight,
      );
    }
    geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    geo.computeVertexNormals();
    const mesh = new T.Mesh(
      geo,
      new T.MeshBasicMaterial({
        map: skin.backdrop,
        side: T.DoubleSide,
        toneMapped: false,
      }),
    );
    group.add(mesh);
  };
  surface(
    [
      -half,
      0,
      -room.depth / 2,
      half,
      0,
      -room.depth / 2,
      half,
      imageHeight,
      -room.depth / 2,
      -half,
      imageHeight,
      -room.depth / 2,
    ],
    true,
  );
  surface(
    [
      -half,
      0,
      -room.depth / 2,
      half,
      0,
      -room.depth / 2,
      half,
      0,
      imageHeight,
      -half,
      0,
      imageHeight,
    ],
    false,
  );
  return group;
}
