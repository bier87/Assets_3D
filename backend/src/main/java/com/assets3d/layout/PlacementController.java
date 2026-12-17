package com.assets3d.layout;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.security.Principal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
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
public class PlacementController {
    private final JdbcTemplate db;
    private final FloorStore floors;
    PlacementController(JdbcTemplate db,FloorStore floors) { this.db=db; this.floors=floors; }

    public record Pose(@NotBlank @Size(max=36) String floorId,
        @NotNull @Digits(integer=10,fraction=5) BigDecimal x,
        @NotNull @Digits(integer=10,fraction=5) BigDecimal y,
        @NotNull @Digits(integer=10,fraction=5) BigDecimal z,
        @NotNull @Min(0) @Max(360) @Digits(integer=3,fraction=5) BigDecimal rotationX,
        @NotNull @Min(0) @Max(360) @Digits(integer=3,fraction=5) BigDecimal rotationY,
        @NotNull @Min(0) @Max(360) @Digits(integer=3,fraction=5) BigDecimal rotationZ) {}
    public record Change(@NotNull @Min(-1) Integer version,@Valid Pose position,Boolean remove) {
        public Change {
            remove = Boolean.TRUE.equals(remove);
        }
    }
    public record Item(@NotNull @Positive Long assetId,@Valid @NotNull Change change) {}
    public record Batch(@NotEmpty @Size(max=100) List<@Valid @NotNull Item> updates) {}
    public record Placement(long assetId,int version,Pose position) {}
    public record Located(Placement placement,String assetCode,String assetName,String modelId,
                          Long parentAssetId,boolean locked,String spaceId,List<String> zoneIds) {}
    public record Movement(String id,String type,OffsetDateTime movedAt,String movedBy,Pose from,Pose to) {}

    private Pose pose(ResultSet r,String prefix) throws SQLException {
        String floor=r.getString(prefix+"floor_id");
        if (floor==null) return null;
        return new Pose(floor,r.getBigDecimal(prefix+"x"),r.getBigDecimal(prefix+"y"),r.getBigDecimal(prefix+"z"),
            r.getBigDecimal(prefix+"rotation_x"),r.getBigDecimal(prefix+"rotation_y"),r.getBigDecimal(prefix+"rotation_z"));
    }

    private static final String SELECT = """
        SELECT p.asset_id,p.row_version,p.building_floor_id AS floor_id,
        p.position_x AS x,p.position_y AS y,p.position_z AS z,p.rotation_x,p.rotation_y,p.rotation_z,
        a.asset_code,a.asset_name,a.model_id,a.parent_asset_id,a.is_locked
        FROM asset_placement p JOIN asset a ON a.asset_id=p.asset_id
        """;

    private Placement read(ResultSet r) throws SQLException {
        return new Placement(r.getLong("asset_id"),r.getInt("row_version"),pose(r,""));
    }

    @GetMapping("/floors/{floor}/assets")
    public List<Located> list(@PathVariable String floor) {
        floors.size(floor,false);
        var shapes = new LinkedHashMap<FloorStore.Space,Polygon>();
        for (var s:floors.spaces(floor)) shapes.put(s,new Polygon(s.points()));
        return db.query(SELECT+" WHERE p.building_floor_id=? ORDER BY p.asset_id",(r,i)->{
            var placement=read(r);
            var pos=placement.position;
            String room=null;
            var zones=new ArrayList<String>();
            for (var entry:shapes.entrySet()) {
                if (!entry.getValue().contains(pos.x.doubleValue(),pos.z.doubleValue())) continue;
                var space=entry.getKey();
                if ("LOGICAL".equals(space.layer())) zones.add(space.id());
                else if (room==null) room=space.id();
            }
            long parent=r.getLong("parent_asset_id");
            Long parentId=r.wasNull()?null:parent;
            return new Located(placement,r.getString("asset_code"),r.getString("asset_name"),r.getString("model_id"),
                parentId,r.getInt("is_locked")==1,room,zones);
        },floor);
    }

    public record Relative(long assetId,String assetCode,BigDecimal x,BigDecimal y,BigDecimal z,
                           BigDecimal rotationX,BigDecimal rotationY,BigDecimal rotationZ) {}

    // Parent first. Use the most recent removal pose when a group is placed again.
    @GetMapping("/assets/{id}/placement-group")
    public List<Relative> group(@PathVariable long id) {
        var pending=new ArrayDeque<Long>();
        pending.add(id);
        var result=new ArrayList<Relative>();
        var seen=new HashSet<Long>();
        while (!pending.isEmpty()) {
            long current=pending.remove();
            if (!seen.add(current) || seen.size()>100) throw new ResponseStatusException(CONFLICT);
            var rows=db.query("""
                SELECT a.*,p.asset_id AS placed FROM asset a LEFT JOIN asset_placement p
                ON p.asset_id=a.asset_id WHERE a.asset_id=?
                """,(r,i)->{
                    if (r.getInt("is_locked")!=0) throw new ResponseStatusException(LOCKED);
                    if (r.getObject("placed")!=null || (current==id && r.getObject("parent_asset_id")!=null))
                        throw new ResponseStatusException(CONFLICT,"Select an unplaced parent");
                    return new Relative(current,r.getString("asset_code"),r.getBigDecimal("position_x"),
                        r.getBigDecimal("position_y"),r.getBigDecimal("position_z"),r.getBigDecimal("rotation_x"),
                        r.getBigDecimal("rotation_y"),r.getBigDecimal("rotation_z"));
                },current);
            if (rows.isEmpty()) throw new ResponseStatusException(NOT_FOUND);
            var asset=rows.get(0);
            var prior=db.query("""
                SELECT * FROM asset_movement WHERE asset_id=? AND movement_type='REMOVE'
                ORDER BY moved_at DESC,movement_id DESC FETCH FIRST 1 ROW ONLY
                """,(r,i)->pose(r,"from_"),current);
            if (!prior.isEmpty()) {
                var p=prior.get(0);
                result.add(new Relative(current,asset.assetCode,p.x,p.y,p.z,p.rotationX,p.rotationY,p.rotationZ));
            } else {
                result.add(new Relative(current,asset.assetCode,
                    asset.x==null?BigDecimal.valueOf(result.size()):asset.x,
                    asset.y==null?BigDecimal.ZERO:asset.y,asset.z==null?BigDecimal.ZERO:asset.z,
                    asset.rotationX,asset.rotationY,asset.rotationZ));
            }
            pending.addAll(db.queryForList("SELECT asset_id FROM asset WHERE parent_asset_id=? ORDER BY asset_id",
                Long.class,current));
        }
        return result;
    }

    @GetMapping("/assets/{id}/movements")
    public List<Movement> history(@PathVariable long id,@RequestParam(defaultValue="0") @Min(0) int page) {
        if (db.queryForList("SELECT asset_id FROM asset WHERE asset_id=?",Long.class,id).isEmpty())
            throw new ResponseStatusException(NOT_FOUND);
        return db.query("""
            SELECT * FROM asset_movement WHERE asset_id=? ORDER BY moved_at DESC,movement_id DESC
            OFFSET ? ROWS FETCH NEXT 100 ROWS ONLY
            """,(r,i)->new Movement(r.getString("movement_id"),r.getString("movement_type"),
                r.getObject("moved_at",OffsetDateTime.class),r.getString("moved_by"),
                pose(r,"from_"),pose(r,"to_")),id,100L*page);
    }

    public record Revision(long number,OffsetDateTime savedAt,String savedBy,int total) {}
    public record Difference(long assetId,String code,Pose before,Pose after) {}

    @GetMapping("/floors/{floor}/revisions")
    public List<Revision> revisions(@PathVariable String floor,@RequestParam(defaultValue="0") @Min(0) int page) {
        floors.size(floor,false);
        return db.query("""
            SELECT v.rev_no,MIN(m.moved_at) AS saved_at,m.moved_by,COUNT(*) AS total
            FROM asset_movement m JOIN placement_revision v ON v.rev_id=m.rev_id
            WHERE m.from_floor_id=? OR m.to_floor_id=?
            GROUP BY v.rev_no,m.moved_by ORDER BY v.rev_no DESC
            OFFSET ? ROWS FETCH NEXT 20 ROWS ONLY
            """,(r,i)->new Revision(r.getLong("rev_no"),r.getObject("saved_at",OffsetDateTime.class),
                r.getString("moved_by"),r.getInt("total")),floor,floor,page*20L);
    }

    // The first subsequent move gives each asset's pose at the selected revision.
    // Include the selected batch too so the initial state can also be restored.
    @GetMapping("/floors/{floor}/revisions/{number}")
    public List<Difference> compare(@PathVariable String floor,@PathVariable long number) {
        floors.size(floor,false);
        return db.query("""
            SELECT ranked.*,a.asset_code FROM (
                SELECT m.*,v.rev_no,ROW_NUMBER() OVER (PARTITION BY m.asset_id ORDER BY v.rev_no) AS seq_no
                FROM asset_movement m JOIN placement_revision v ON v.rev_id=m.rev_id
                WHERE (m.from_floor_id=? OR m.to_floor_id=?) AND v.rev_no>=?
            ) ranked JOIN asset a ON a.asset_id=ranked.asset_id
            WHERE ranked.seq_no=1 ORDER BY a.asset_code
            """,(r,i)->{
                var prior=pose(r,"from_");
                var next=r.getLong("rev_no")==number?pose(r,"to_"):prior;
                return new Difference(r.getLong("asset_id"),r.getString("asset_code"),
                    prior!=null && floor.equals(prior.floorId)?prior:null,
                    next!=null && floor.equals(next.floorId)?next:null);
            },floor,floor,number);
    }

    @PutMapping("/assets/{id}/placement")
    @Transactional
    public Placement put(@PathVariable long id,@Valid @RequestBody Change change,Principal actor) {
        if (change.position==null) throw new ResponseStatusException(BAD_REQUEST,"Position required");
        return apply(List.of(new Item(id,change)),actor).get(0);
    }

    @DeleteMapping("/assets/{id}/placement")
    @Transactional
    @ResponseStatus(NO_CONTENT)
    public void remove(@PathVariable long id,@RequestParam @Min(0) int version,Principal actor) {
        apply(List.of(new Item(id,new Change(version,null,true))),actor);
    }

    @PutMapping("/placements/batch")
    @Transactional
    public List<Placement> batch(@Valid @RequestBody Batch input,Principal actor) {
        return apply(input.updates,actor);
    }

    private List<Placement> apply(List<Item> items,Principal actor) {
        var updates=new TreeMap<Long,Change>();
        var sizes=new TreeMap<String,FloorStore.SizeData>();
        for (Item item:items) {
            if (item.change.remove != (item.change.position==null))
                throw new ResponseStatusException(BAD_REQUEST,"Provide a position or explicitly request removal");
            if (updates.put(item.assetId,item.change)!=null) throw new ResponseStatusException(BAD_REQUEST,"Duplicate asset");
            if (item.change.position!=null) sizes.put(item.change.position.floorId,null);
        }
        // Acquire all destination floor locks first, then asset locks in ascending ID order.
        sizes.replaceAll((id,unused)->floors.size(id,true));
        var previous=new HashMap<Long,Placement>();
        for (var entry:updates.entrySet()) {
            long id=entry.getKey();
            var change=entry.getValue();
            var locks=db.queryForList("SELECT is_locked FROM asset WHERE asset_id=? FOR UPDATE",Integer.class,id);
            if (locks.isEmpty()) throw new ResponseStatusException(NOT_FOUND,"Asset not found");
            if (locks.get(0)!=0) throw new ResponseStatusException(LOCKED,"Asset is locked");
            var old=db.query(SELECT+" WHERE p.asset_id=?",(r,i)->read(r),id).stream().findFirst().orElse(null);
            if (old==null ? change.version!=-1 || change.position==null : change.version!=old.version)
                throw new ResponseStatusException(CONFLICT,"Stale placement");
            previous.put(id,old);
            var pos=change.position;
            if (pos!=null) sizes.get(pos.floorId).check(pos.x,pos.z);
        }

        // A floor change must include the entire connected parent/child group.
        for (var entry:updates.entrySet()) {
            long id=entry.getKey();
            var old=previous.get(id);
            String target=floorOf(entry.getValue());
            if (Objects.equals(target,old==null?null:old.position.floorId)) continue;
            var related=db.queryForList("""
                SELECT asset_id FROM asset WHERE parent_asset_id=?
                UNION ALL SELECT parent_asset_id FROM asset WHERE asset_id=? AND parent_asset_id IS NOT NULL
                """,Long.class,id,id);
            for (long other:related) {
                if (!updates.containsKey(other) || !Objects.equals(target,floorOf(updates.get(other))))
                    throw new ResponseStatusException(CONFLICT,"Move related assets together");
            }
        }

        String revision=UUID.randomUUID().toString();
        db.update("INSERT INTO placement_revision(rev_id) VALUES (?)",revision);
        var result=new ArrayList<Placement>();
        for (var item:items) {
            long id=item.assetId;
            var old=previous.get(id);
            var pos=item.change.position;
            if (pos==null) {
                db.update("DELETE FROM asset_placement WHERE asset_id=?",id);
            } else {
                int version;
                if (old==null) {
                    // Do not reuse version zero after a remove/reinsert.
                    version=db.queryForObject("SELECT COUNT(*) FROM asset_movement WHERE asset_id=?",Integer.class,id);
                    db.update("""
                        INSERT INTO asset_placement(building_floor_id,position_x,position_y,position_z,
                        rotation_x,rotation_y,rotation_z,row_version,asset_id) VALUES (?,?,?,?,?,?,?,?,?)
                        """,pos.floorId,pos.x,pos.y,pos.z,pos.rotationX,pos.rotationY,pos.rotationZ,version,id);
                } else {
                    version=old.version+1;
                    db.update("""
                        UPDATE asset_placement SET building_floor_id=?,position_x=?,position_y=?,position_z=?,
                        rotation_x=?,rotation_y=?,rotation_z=?,row_version=? WHERE asset_id=?
                        """,pos.floorId,pos.x,pos.y,pos.z,pos.rotationX,pos.rotationY,pos.rotationZ,version,id);
                }
                result.add(new Placement(id,version,pos));
            }
            recordMovement(revision,id,old==null?null:old.position,pos,actor==null?"anonymous":actor.getName());
        }
        return result;
    }

    private String floorOf(Change c) { return c.position==null?null:c.position.floorId; }

    private void recordMovement(String revision,long id,Pose from,Pose to,String actor) {
        db.update("""
            INSERT INTO asset_movement(rev_id,movement_id,asset_id,movement_type,moved_by,
            from_floor_id,from_x,from_y,from_z,from_rotation_x,from_rotation_y,from_rotation_z,
            to_floor_id,to_x,to_y,to_z,to_rotation_x,to_rotation_y,to_rotation_z)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
            """,revision,UUID.randomUUID().toString(),id,from==null?"PLACE":to==null?"REMOVE":"MOVE",actor,
            from==null?null:from.floorId,from==null?null:from.x,from==null?null:from.y,from==null?null:from.z,
            from==null?null:from.rotationX,from==null?null:from.rotationY,from==null?null:from.rotationZ,
            to==null?null:to.floorId,to==null?null:to.x,to==null?null:to.y,to==null?null:to.z,
            to==null?null:to.rotationX,to==null?null:to.rotationY,to==null?null:to.rotationZ);
    }
}
