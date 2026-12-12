package com.assets3d.layout;

import java.awt.geom.Area;
import java.awt.geom.Line2D;
import java.awt.geom.Path2D;
import java.math.BigDecimal;
import java.util.List;

final class Polygon {
    public record Point(BigDecimal x, BigDecimal z) {}
    private final Path2D.Double path = new Path2D.Double();
    private final List<Line2D.Double> edges;

    Polygon(List<Point> points) {
        int n = points.size();
        if (n < 3 || n > 256) throw new IllegalArgumentException("Expected 3 to 256 points");
        edges = new java.util.ArrayList<>(n);
        for (int i=0; i<n; i++) {
            Point a = points.get(i), b = points.get((i+1)%n);
            double x = a.x.doubleValue(), z = a.z.doubleValue();
            var edge = new Line2D.Double(x, z, b.x.doubleValue(), b.z.doubleValue());
            if (edge.getP1().equals(edge.getP2())) throw new IllegalArgumentException("Repeated point");
            if (i==0) path.moveTo(x,z); else path.lineTo(x,z);
            edges.add(edge);
        }
        path.closePath();
        for (int i=0; i<n; i++) {
            var edge = edges.get(i);
            var next = edges.get((i+1)%n);
            if (edge.ptSegDist(next.getP2()) == 0 || next.ptSegDist(edge.getP1()) == 0)
                throw new IllegalArgumentException("Backtracking edge");
            for (int j=i+2; j<n; j++) {
                if (i==0 && j==n-1) continue;
                if (edge.intersectsLine(edges.get(j))) throw new IllegalArgumentException("Crossed edges");
            }
        }
        if (new Area(path).isEmpty()) throw new IllegalArgumentException("Empty polygon");
    }

    boolean overlaps(Polygon other) {
        if (!path.getBounds2D().intersects(other.path.getBounds2D())) return false;
        var intersection = new Area(path);
        intersection.intersect(new Area(other.path));
        return !intersection.isEmpty();
    }

    boolean contains(double x, double z) {
        return path.contains(x,z) || edges.stream().anyMatch(e -> e.ptSegDist(x,z) < 1e-8);
    }
}
