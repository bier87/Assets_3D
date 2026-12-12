package com.assets3d.location;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.*;
import java.math.BigDecimal;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/locations")
public class LocationController {
    private final JdbcTemplate db;
    private final boolean floorLayout;
    public LocationController(JdbcTemplate db,
            @org.springframework.beans.factory.annotation.Value("${assets.floor-layout:false}") boolean floorLayout) {
        this.db = db;
        this.floorLayout = floorLayout;
    }

    private void checkWritable(Level level) {
        if (floorLayout && level==Level.room)
            throw new ResponseStatusException(HttpStatus.CONFLICT,"Use the space API");
    }

    // Only these internal identifiers can be interpolated into SQL.
    public enum Level {
        building("BUILDING", null, "BUILDING_FLOOR"),
        floor("BUILDING_FLOOR", "BUILDING_ID", "ROOM"),
        room("ROOM", "BUILDING_FLOOR_ID", "ASSET");
        final String table, parent, child, id;
        Level(String table, String parent, String child) {
            this.table = table;
            this.parent = parent;
            this.child = child;
            id = table + "_ID";
        }
    }

    public record FloorPose(
            @NotNull @Min(-9999) @Max(9999) Integer floorNumber,
            @NotNull @Digits(integer=9,fraction=3) BigDecimal elevation,
            @NotNull @Positive @Digits(integer=9,fraction=3) BigDecimal floorHeight,
            @NotNull @Digits(integer=9,fraction=3) BigDecimal positionX,
            @NotNull @Digits(integer=9,fraction=3) BigDecimal positionZ,
            @NotNull @DecimalMin("0") @DecimalMax("360") @Digits(integer=3,fraction=3) BigDecimal rotationY) {}

    public record RoomPose(
            @NotNull @Digits(integer=9,fraction=3) BigDecimal positionX,
            @NotNull @Digits(integer=9,fraction=3) BigDecimal positionY,
            @NotNull @Digits(integer=9,fraction=3) BigDecimal positionZ,
            @NotNull @DecimalMin("0") @DecimalMax("360") @Digits(integer=3,fraction=3) BigDecimal rotationY,
            @NotNull @Positive @Digits(integer=9,fraction=3) BigDecimal width,
            @NotNull @Positive @Digits(integer=9,fraction=3) BigDecimal depth) {}

    public enum SpaceType { ROOM, OPEN_AREA, COMMON_AREA, STORAGE, CORRIDOR }
    public record Input(@NotBlank @Size(max=40) String code,
                        @NotBlank @Size(max=150) String name,
                        @Size(max=36) String parentId, @Valid FloorPose pose, @Valid RoomPose roomPose, SpaceType spaceType, Boolean planLocked) {}
    public record Location(String kind, String id, String code, String name, String parentId, long count, String modelId, FloorPose pose, RoomPose roomPose, SpaceType spaceType, Boolean planLocked) {}

    @GetMapping("/layout-mode")
    public Map<String,Boolean> layoutMode() { return Map.of("floorLayout",floorLayout); }

    @GetMapping
    public List<Location> list() {
        List<Location> result = new ArrayList<>();
        for (Level l : Level.values()) {
            String sql = "SELECT a." + l.id + ", a.LOCATION_CODE, a.LOCATION_NAME, " +
                (l.parent == null ? "NULL" : "a." + l.parent) +
                ", (SELECT COUNT(*) FROM " + l.child + " c WHERE c." + l.id + "=a." + l.id +
                "), a.MODEL_ID" + (l==Level.floor ?
                ", a.FLOOR_NUMBER, a.ELEVATION, a.FLOOR_HEIGHT, a.POSITION_X, a.POSITION_Z, a.ROTATION_Y" :
                l==Level.room ? ", a.POSITION_X, a.POSITION_Y, a.POSITION_Z, a.ROTATION_Y, a.PLAN_WIDTH, a.PLAN_DEPTH, a.SPACE_TYPE, a.PLAN_LOCKED" : "") +
                " FROM " + l.table + " a ORDER BY " + (l==Level.floor?"a.FLOOR_NUMBER, ":"") + "a.LOCATION_CODE";
            result.addAll(db.query(sql, (rs, n) -> new Location(l.name(), rs.getString(1),
                rs.getString(2), rs.getString(3), rs.getString(4), rs.getLong(5), rs.getString(6),
                l==Level.floor ? new FloorPose(rs.getInt(7),rs.getBigDecimal(8),rs.getBigDecimal(9),
                    rs.getBigDecimal(10),rs.getBigDecimal(11),rs.getBigDecimal(12)) : null,
                l==Level.room && rs.getBigDecimal(7)!=null ? new RoomPose(rs.getBigDecimal(7),
                    rs.getBigDecimal(8),rs.getBigDecimal(9),rs.getBigDecimal(10),
                    rs.getBigDecimal(11),rs.getBigDecimal(12)) : null,
                l==Level.room ? SpaceType.valueOf(rs.getString(13)) : null,
                l==Level.room ? rs.getInt(14)!=0 : null)));
        }
        return result;
    }

    @PostMapping({"/{kind}", "/placed/{kind}"})
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public Map<String,String> create(@PathVariable Level kind, @Valid @RequestBody Input input) {
        checkWritable(kind);
        String id = UUID.randomUUID().toString();
        String code = input.code().strip().toUpperCase(Locale.ROOT);
        if (code.length()>40) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        String sql = "INSERT INTO " + kind.table + " (" + kind.id + ",LOCATION_CODE,LOCATION_NAME";
        if (kind.parent == null) {
            db.update(sql + ") VALUES (?,?,?)", id, code, input.name().strip());
        } else {
            if (input.parentId()==null || input.parentId().isBlank())
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            if(kind==Level.floor){
                Integer number=input.pose()!=null?input.pose().floorNumber():db.queryForObject(
                    "SELECT COALESCE(MAX(FLOOR_NUMBER),0)+1 FROM BUILDING_FLOOR WHERE BUILDING_ID=?",Integer.class,input.parentId());
                db.update(sql+", BUILDING_ID, FLOOR_NUMBER) VALUES (?,?,?,?,?)",id,code,input.name().strip(),input.parentId(),number);
                savePose(id,input.pose());
            } else db.update(sql + "," + kind.parent + ") VALUES (?,?,?,?)", id, code, input.name().strip(), input.parentId());
        }
        if(kind==Level.room)saveRoom(id,input);
        return Map.of("id", id);
    }

    @PutMapping({"/{kind}/{id}", "/placed/{kind}/{id}"})
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    public void rename(@PathVariable Level kind, @PathVariable String id, @Valid @RequestBody Input input) {
        checkWritable(kind);
        String code = input.code().strip().toUpperCase(Locale.ROOT);
        if (code.length()>40) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        if (db.update("UPDATE "+kind.table+" SET LOCATION_CODE=?, LOCATION_NAME=? WHERE "+kind.id+"=?",
            code, input.name().strip(), id)==0) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        if(kind==Level.floor)savePose(id,input.pose());
        if(kind==Level.room)saveRoom(id,input);
    }

    public record Change(@Size(max=36) String id, @NotNull @Valid Input space) {}
    public record Plan(@NotEmpty List<@NotNull @Valid Change> changes) {}

    @PutMapping("/floors/{floorId}/layout")
    @Transactional
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void layout(@PathVariable String floorId, @Valid @RequestBody Plan plan) {
        checkWritable(Level.room);
        for (Change change : plan.changes()) {
            Input space = change.space();
            if (!floorId.equals(space.parentId()) || space.roomPose()==null || space.spaceType()==null)
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            if (change.id()==null) {
                create(Level.room,space);
            } else {
                if (db.queryForList("SELECT ROOM_ID FROM ROOM WHERE ROOM_ID=? AND BUILDING_FLOOR_ID=? FOR UPDATE",
                        String.class,change.id(),floorId).isEmpty())
                    throw new ResponseStatusException(HttpStatus.CONFLICT);
                rename(Level.room,change.id(),space);
            }
        }
    }

    private void saveRoom(String id, Input input) {
        RoomPose p=input.roomPose();
        if (p!=null && !Boolean.FALSE.equals(input.planLocked()) &&
                db.queryForObject("SELECT PLAN_LOCKED FROM ROOM WHERE ROOM_ID=?",Integer.class,id)==1) {
            if (db.queryForObject("SELECT COUNT(*) FROM ROOM WHERE ROOM_ID=? AND POSITION_X=? AND POSITION_Y=? AND POSITION_Z=? AND ROTATION_Y=? AND PLAN_WIDTH=? AND PLAN_DEPTH=?",
                    Integer.class,id,p.positionX(),p.positionY(),p.positionZ(),p.rotationY(),p.width(),p.depth())==0)
                throw new ResponseStatusException(HttpStatus.LOCKED);
        }
        if(input.spaceType()!=null)db.update("UPDATE ROOM SET SPACE_TYPE=? WHERE ROOM_ID=?",input.spaceType().name(),id);
        if(input.planLocked()!=null)db.update("UPDATE ROOM SET PLAN_LOCKED=? WHERE ROOM_ID=?",input.planLocked()?1:0,id);
        if(p==null)return;
        db.update("UPDATE ROOM SET POSITION_X=?, POSITION_Y=?, POSITION_Z=?, ROTATION_Y=?, "+
                "PLAN_WIDTH=?, PLAN_DEPTH=? WHERE ROOM_ID=?",p.positionX(),p.positionY(),p.positionZ(),
                p.rotationY().remainder(BigDecimal.valueOf(360)),p.width(),p.depth(),id);
    }

    private void savePose(String id, FloorPose pose){
        if(pose==null)return;
        db.update("UPDATE BUILDING_FLOOR SET FLOOR_NUMBER=?, ELEVATION=?, FLOOR_HEIGHT=?, "+
            "POSITION_X=?, POSITION_Z=?, ROTATION_Y=? WHERE BUILDING_FLOOR_ID=?",
            pose.floorNumber(), pose.elevation(),pose.floorHeight(),pose.positionX(),pose.positionZ(),
            pose.rotationY().remainder(BigDecimal.valueOf(360)),id);
    }

    @DeleteMapping("/{kind}/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void remove(@PathVariable Level kind, @PathVariable String id) {
        checkWritable(kind);
        if ("default-office".equals(id)) throw new ResponseStatusException(HttpStatus.CONFLICT);
        if (db.update("DELETE FROM "+kind.table+" WHERE "+kind.id+"=?",id)==0)
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    }

    @ExceptionHandler(DataIntegrityViolationException.class)
    public ResponseEntity<Void> conflict() { return ResponseEntity.status(HttpStatus.CONFLICT).build(); }
}
