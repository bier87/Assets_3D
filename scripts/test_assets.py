"""Run against the local development API only."""
import json
import uuid
from urllib.request import Request, urlopen
from urllib.error import HTTPError

BASE = "http://127.0.0.1:8086/api/assets"


def call(method, path="", data=None, expected=200):
    body = json.dumps(data).encode() if data is not None else None
    req = Request(BASE + path, data=body, method=method,
                  headers={"Content-Type": "application/json"})
    try:
        response = urlopen(req, timeout=10)
    except HTTPError as error:
        response = error
    with response:
        raw = response.read()
        print(method, path, response.status)
        if response.status != expected:
            raise RuntimeError(raw[:500])
        return json.loads(raw) if raw and expected < 400 else None


def main():
    code = "TEST-" + uuid.uuid4().hex
    data = {"assetCode": code, "assetName": "เครื่องทดสอบ"}
    call("POST", data=dict(data, assetName=" "), expected=400)
    asset = call("POST", data=data, expected=201)
    path = "/" + str(asset["assetId"])
    try:
        call("POST", data=data, expected=409)
        assert call("GET", path)["assetCode"] == code
        assert call("GET", "?q=" + code.lower())["total"] == 1
        pose = {"x": 1, "y": 0, "z": -1}
        call("PUT", path + "/position", dict(pose, rotationX=45, rotationY=90, rotationZ=315))
        child = call("POST", data=dict(data, assetCode=code+"-B"), expected=201)
        child_path = "/" + str(child["assetId"])
        try:
            updates = [{"id": asset["assetId"], "position": dict(pose, x=2)},
                       {"id": child["assetId"], "position": dict(pose, x=3)}]
            call("PUT", "/positions", {"updates": updates}, expected=204)
            assert call("GET", path)["positionX"] == 2
            assert call("GET", child_path)["positionX"] == 3
            parent = {"parentAssetId": asset["assetId"]}
            room = "/rooms/default-office"
            membership = child_path + room
            assert call("GET", "/available?q=" + code)["total"] == 2
            assert call("PUT", membership, pose)["roomId"] == "default-office"
            assert call("GET", "/available?q=" + code)["total"] == 1
            assert any(a["assetId"] == child["assetId"] and a["positionZ"] == -1 for a in call("GET", room))
            call("PUT", membership, pose, expected=409)
            call("PUT", child_path + "/parent", parent, expected=409)
            call("PUT", child_path + "/lock", {"locked": True})
            call("DELETE", membership, expected=423)
            call("PUT", child_path + "/lock", {"locked": False})
            call("DELETE", membership)
            assert call("GET", child_path).get("roomId") is None
            assert call("GET", child_path).get("positionX") is None
            call("PUT", path + "/parent", parent, expected=409)
            call("PUT", child_path + "/parent", parent)
            call("PUT", membership, pose, expected=409)
            assert call("GET", child_path)["parentAssetId"] == asset["assetId"]
            call("PUT", path + "/parent", {"parentAssetId": child["assetId"]}, expected=409)
            call("DELETE", path, expected=409)
            assert call("DELETE", child_path + "/parent").get("parentAssetId") is None
            locked = call("PUT", child_path + "/lock", {"locked": True})
            call("PUT", child_path + "/parent", parent, expected=423)
            assert locked["locked"] and locked["lockedAt"]
            assert call("GET", child_path)["locked"]
            call("PUT", child_path + "/position", pose, expected=423)
            updates[0]["position"]["x"] = 4
            call("PUT", "/layout/positions", {"updates": updates}, expected=423)
            assert call("GET", path)["positionX"] == 2
            unlocked = call("PUT", child_path + "/lock", {"locked": False})
            assert not unlocked["locked"] and unlocked.get("lockedAt") is None
            call("PUT", child_path + "/position", pose)
            call("PUT", "/positions", {"updates": updates + [updates[0]]}, expected=400)
            assert call("GET", path)["positionX"] == 2
        finally:
            call("DELETE", child_path, expected=204)
        tilted = call("GET", path)
        assert [tilted["rotation" + axis] for axis in "XYZ"] == [45, 90, 315]
        for angle in (90, 360, 275):
            call("PUT", path + "/position", dict(pose, rotationY=angle))
            assert call("GET", path)["rotationY"] == angle % 360
        call("PUT", path + "/position", dict(pose, rotationY=361), expected=400)
        call("PUT", path + "/position", pose)
        assert call("GET", path)["rotationY"] == 275
        assert call("GET", path)["rotationZ"] == 315
        call("PUT", path + "/position", dict(pose, rotationX=361), expected=400)
        data["assetName"] = "แก้ไขชื่อทดสอบ"
        call("PUT", path, data)
        assert call("GET", path)["assetName"] == data["assetName"]
    finally:
        call("DELETE", path, expected=204)
    call("GET", path, expected=404)
    print("PASS")


if __name__ == "__main__":
    main()
