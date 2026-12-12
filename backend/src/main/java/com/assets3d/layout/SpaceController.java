package com.assets3d.layout;

import com.assets3d.layout.Polygon.Point;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.util.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@RestController
@RequestMapping("/api")
@ConditionalOnProperty(name="assets.floor-layout",havingValue="true")
public class SpaceController {
    private final JdbcTemplate db;
    private final FloorStore floors;
    SpaceController(JdbcTemplate db, FloorStore floors) { this.db=db; this.floors=floors; }

    public record Resize(@NotNull @Positive @Digits(integer=9,fraction=3) BigDecimal width,
                         @NotNull @Positive @Digits(integer=9,fraction=3) BigDecimal depth,
                         BigDecimal previousWidth, BigDecimal previousDepth) {}

    @GetMapping("/floors/{floor}/size")
    public FloorStore.SizeData size(@PathVariable String floor) { return floors.size(floor,false); }

    @PutMapping("/floors/{floor}/size")
    @Transactional
    public FloorStore.SizeData resize(@PathVariable String floor, @Valid @RequestBody Resize input) {
        var old = floors.size(floor,true);
        if (!same(old.width(),input.previousWidth) || !same(old.depth(),input.previousDepth))
            throw new ResponseStatusException(CONFLICT,"Floor dimensions changed");
        var size = new FloorStore.SizeData(input.width,input.depth);
        db.query("""
            SELECT position_x,position_z FROM asset_placement WHERE building_floor_id=?
            UNION ALL SELECT p.position_x,p.position_z FROM space_point p JOIN floor_space s
            ON s.space_id=p.space_id WHERE s.building_floor_id=?
            """, r -> { size.check(r.getBigDecimal(1),r.getBigDecimal(2)); },floor,floor);
        db.update("UPDATE building_floor SET plan_width=?,plan_depth=? WHERE building_floor_id=?",
            input.width,input.depth,floor);
        return size;
    }

    private boolean same(BigDecimal a, BigDecimal b) {
        return a==null ? b==null : b!=null && a.compareTo(b)==0;
    }

    public record Input(@NotBlank @Size(max=40) String code, @NotBlank @Size(max=150) String name,
        @Pattern(regexp="[A-Z][A-Z0-9_]{0,29}") @NotNull String type,
        @Pattern(regexp="PHYSICAL|LOGICAL") @NotNull String layer,
        Boolean showWall, @Positive @Digits(integer=9,fraction=3) BigDecimal wallHeight,
        @Pattern(regexp="#[0-9a-fA-F]{6}") String color, Boolean locked,
        @Size(max=36) String modelId, @PositiveOrZero Integer version,
        @NotNull @Size(min=3,max=256) List<@NotNull Point> points) {
        public Input {
            showWall = Boolean.TRUE.equals(showWall);
            locked = Boolean.TRUE.equals(locked);
        }
    }

    @GetMapping("/floors/{floor}/spaces")
    public List<FloorStore.Space> list(@PathVariable String floor) {
        floors.size(floor,false);
        return floors.spaces(floor);
    }

    @PostMapping("/floors/{floor}/spaces")
    @ResponseStatus(CREATED)
    @Transactional
    public FloorStore.Space create(@PathVariable String floor,@Valid @RequestBody Input input) {
        return save(floor,UUID.randomUUID().toString(),input,true);
    }

    private String floorOf(String id) {
        return db.queryForList("SELECT building_floor_id FROM floor_space WHERE space_id=?",String.class,id)
            .stream().findFirst().orElseThrow(()->new ResponseStatusException(NOT_FOUND));
    }

    @PutMapping("/spaces/{id}")
    @Transactional
    public FloorStore.Space update(@PathVariable String id,@Valid @RequestBody Input input) {
        return save(floorOf(id),id,input,false);
    }

    private FloorStore.Space save(String floor,String id,Input in,boolean create) {
        var size = floors.size(floor,true);
        for (var p:in.points) {
            if (p.x()==null || p.z()==null || p.x().scale()>5 || p.z().scale()>5)
                throw new ResponseStatusException(BAD_REQUEST,"Invalid point");
            size.check(p.x(),p.z());
        }
        Polygon shape;
        try { shape = new Polygon(in.points); }
        catch (IllegalArgumentException e) { throw new ResponseStatusException(BAD_REQUEST,e.getMessage()); }
        for (var other : floors.spaces(floor)) {
            if (other.id().equals(id)) {
                if (!Objects.equals(in.version,other.version())) throw new ResponseStatusException(CONFLICT);
                if (other.locked()) throw new ResponseStatusException(LOCKED);
            } else if (in.layer.equals("PHYSICAL") && other.layer().equals("PHYSICAL")
                    && shape.overlaps(new Polygon(other.points()))) {
                throw new ResponseStatusException(CONFLICT,"Physical spaces overlap");
            }
        }
        String code=in.code.strip().toUpperCase(Locale.ROOT);
        if (code.length()>40) throw new ResponseStatusException(BAD_REQUEST);
        if (create) {
            db.update("""
                INSERT INTO floor_space(space_id,building_floor_id,location_code,location_name,space_type,
                    space_layer,show_wall,wall_height,color_hex,plan_locked,model_id)
                VALUES (?,?,?,?,?,?,?,?,?,?,?)
                """,id,floor,code,in.name.strip(),in.type,in.layer,in.showWall?1:0,in.wallHeight,
                in.color,in.locked?1:0,in.modelId);
        } else {
            int changed=db.update("""
                UPDATE floor_space SET location_code=?,location_name=?,space_type=?,space_layer=?,
                show_wall=?,wall_height=?,color_hex=?,plan_locked=?,model_id=?,row_version=row_version+1
                WHERE space_id=? AND row_version=?
                """,code,in.name.strip(),in.type,in.layer,in.showWall?1:0,in.wallHeight,in.color,
                in.locked?1:0,in.modelId,id,in.version);
            if (changed!=1) throw new ResponseStatusException(CONFLICT);
            db.update("DELETE FROM space_point WHERE space_id=?",id);
        }
        var points = new ArrayList<Object[]>();
        for (var p:in.points) points.add(new Object[]{id,points.size(),p.x(),p.z()});
        db.batchUpdate("INSERT INTO space_point(space_id,point_order,position_x,position_z) VALUES (?,?,?,?)",points);
        return floors.spaces(floor).stream().filter(s->s.id().equals(id)).findFirst().orElseThrow();
    }

    @PutMapping("/spaces/{id}/lock")
    @Transactional
    @ResponseStatus(NO_CONTENT)
    public void lock(@PathVariable String id,@RequestParam boolean locked,@RequestParam int version) {
        floors.size(floorOf(id),true);
        if (db.update("UPDATE floor_space SET plan_locked=?,row_version=row_version+1 WHERE space_id=? AND row_version=?",
                locked?1:0,id,version)!=1) throw new ResponseStatusException(CONFLICT);
    }

    @DeleteMapping("/spaces/{id}")
    @Transactional
    @ResponseStatus(NO_CONTENT)
    public void delete(@PathVariable String id,@RequestParam int version) {
        floors.size(floorOf(id),true);
        if (db.update("DELETE FROM floor_space WHERE space_id=? AND row_version=? AND plan_locked=0",id,version)!=1)
            throw new ResponseStatusException(CONFLICT,"Locked or stale space");
    }
}
