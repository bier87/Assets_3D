package com.assets3d.layout;

import java.math.BigDecimal;
import java.util.ArrayList;

public class PolygonCheck {
    static Polygon polygon(int... coords) {
        var points=new ArrayList<Polygon.Point>();
        for (int i=0;i<coords.length;i+=2)
            points.add(new Polygon.Point(BigDecimal.valueOf(coords[i]),BigDecimal.valueOf(coords[i+1])));
        return new Polygon(points);
    }
    static void invalid(int... points) {
        try { polygon(points); throw new AssertionError("Invalid polygon accepted"); }
        catch (IllegalArgumentException expected) { }
    }
    public static void main(String[] args) {
        var room=polygon(-2,-2,2,-2,2,2,-2,2);
        assert room.contains(0,0);
        assert room.contains(2,0);
        assert !room.contains(2.01,0);
        assert !room.overlaps(polygon(2,-2,4,-2,4,2,2,2));
        assert room.overlaps(polygon(1,0,3,-1,3,1));
        assert room.overlaps(polygon(0,0,1,0,1,1));
        var l=polygon(0,0,4,0,4,2,2,2,2,4,0,4);
        assert l.contains(1,3) && !l.contains(3,3);
        invalid(0,0,2,2,0,2,2,0);
        invalid(0,0,1,0,1,0,1,1);
        invalid(0,0,1,0,2,0);
        invalid(0,0,2,0,1,0,1,1);
        System.out.println("PASS polygon checks");
    }
}
