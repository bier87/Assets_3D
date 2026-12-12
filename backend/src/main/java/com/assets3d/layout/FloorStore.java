package com.assets3d.layout;

import java.math.BigDecimal;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@Component
class FloorStore {
    private final JdbcTemplate db;
    FloorStore(JdbcTemplate db) { this.db = db; }

    record SizeData(BigDecimal width, BigDecimal depth) {
        void check(BigDecimal x, BigDecimal z) {
            if (width==null || depth==null) throw new ResponseStatusException(CONFLICT,"Set floor dimensions first");
            if (x.abs().multiply(BigDecimal.valueOf(2)).compareTo(width)>0 ||
                z.abs().multiply(BigDecimal.valueOf(2)).compareTo(depth)>0)
                throw new ResponseStatusException(BAD_REQUEST,"Outside floor bounds");
        }
    }

    SizeData size(String id, boolean lock) {
        var rows = db.query("SELECT plan_width,plan_depth FROM building_floor WHERE building_floor_id=?"+
            (lock ? " FOR UPDATE" : ""), (r,i)->new SizeData(r.getBigDecimal(1),r.getBigDecimal(2)), id);
        if (rows.isEmpty()) throw new ResponseStatusException(NOT_FOUND,"Floor not found");
        return rows.get(0);
    }

    record Space(String id, String floorId, String code, String name, String type, String layer,
                 boolean showWall, BigDecimal wallHeight, String color, boolean locked,
                 String modelId, int version, List<Polygon.Point> points) {}

    List<Space> spaces(String floor) {
        var rows = new LinkedHashMap<String,Space>();
        db.query("""
            SELECT s.*,p.position_x,p.position_z FROM floor_space s
            LEFT JOIN space_point p ON p.space_id=s.space_id
            WHERE s.building_floor_id=? ORDER BY s.location_code,s.space_id,p.point_order
            """, r -> {
                String id = r.getString("space_id");
                if (!rows.containsKey(id)) rows.put(id,new Space(id,floor,r.getString("location_code"),
                    r.getString("location_name"),r.getString("space_type"),r.getString("space_layer"),
                    r.getInt("show_wall")==1,r.getBigDecimal("wall_height"),r.getString("color_hex"),
                    r.getInt("plan_locked")==1,r.getString("model_id"),r.getInt("row_version"),new ArrayList<>()));
                if (r.getBigDecimal("position_x")!=null)
                    rows.get(id).points.add(new Polygon.Point(r.getBigDecimal("position_x"),r.getBigDecimal("position_z")));
            },floor);
        return List.copyOf(rows.values());
    }
}
