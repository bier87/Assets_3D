package com.assets3d.layout;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.security.Principal;
import java.util.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;
import static com.assets3d.layout.PlacementController.*;

@RestController
@RequestMapping("/api/spaces")
@ConditionalOnProperty(name="assets.floor-layout",havingValue="true")
public class SpaceMoveController {
    private final FloorStore floors;
    private final PlacementController placements;
    private final SpaceController spaces;

    SpaceMoveController(FloorStore floors,PlacementController placements,SpaceController spaces) {
        this.floors=floors;
        this.placements=placements;
        this.spaces=spaces;
    }

    public record Move(@NotBlank String floorId, @Valid @NotNull SpaceController.Input space,
                       @NotEmpty @Size(max=100) Map<Long,@NotNull Integer> versions) {}

    // Derive membership and the displacement on the server. Never trust client-supplied poses.
    @PostMapping("/{id}/move")
    @Transactional
    public FloorStore.Space move(@PathVariable String id,@Valid @RequestBody Move request,Principal actor) {
        String floor=request.floorId;
        floors.size(floor,true);
        var old=floors.spaces(floor).stream().filter(s->s.id().equals(id)).findFirst()
                .orElseThrow(()->new ResponseStatusException(NOT_FOUND));
        var input=request.space;
        if (!"PHYSICAL".equals(old.layer()) || !old.layer().equals(input.layer())
                || old.points().size()!=input.points().size())
            throw new ResponseStatusException(BAD_REQUEST,"Only a physical space may translate its contents");
        var rows=placements.list(floor);
        var ids=new HashSet<Long>();
        for (var asset:rows) if (id.equals(asset.spaceId())) ids.add(asset.placement().assetId());
        if (!ids.equals(request.versions.keySet())) throw new ResponseStatusException(CONFLICT,"Membership changed");
        for (var row:rows) {
            if (row.parentAssetId()!=null && ids.contains(row.parentAssetId())!=ids.contains(row.placement().assetId()))
                throw new ResponseStatusException(CONFLICT,"A group crosses the boundary");
        }

        // The space update validates bounds, version, shape, lock and overlap. Any later failure rolls it back.
        var saved=spaces.update(id,input);
        var dx=saved.points().get(0).x().subtract(old.points().get(0).x());
        var dz=saved.points().get(0).z().subtract(old.points().get(0).z());
        if (dx.signum()==0 && dz.signum()==0) throw new ResponseStatusException(BAD_REQUEST);
        for (int i=1;i<old.points().size();i++) {
            var a=old.points().get(i);
            var b=saved.points().get(i);
            if (a.x().add(dx).compareTo(b.x())!=0 || a.z().add(dz).compareTo(b.z())!=0)
                throw new ResponseStatusException(BAD_REQUEST,"Resize and rotate separately");
        }
        var changes=new ArrayList<Item>();
        for (var asset:rows) {
            var placement=asset.placement();
            long key=placement.assetId();
            if (!ids.contains(key)) continue;
            var p=placement.position();
            var next=new Pose(floor,p.x().add(dx),p.y(),p.z().add(dz),p.rotationX(),p.rotationY(),p.rotationZ());
            if (rows.stream().anyMatch(other -> !ids.contains(other.placement().assetId())
                    && sameAnchor(next,other.placement().position())))
                throw new ResponseStatusException(CONFLICT,"Target position occupied");
            changes.add(new Item(key,new Change(request.versions.get(key),next,false)));
        }
        placements.batch(new Batch(changes),actor);
        return saved;
    }

    private static boolean sameAnchor(Pose a,Pose b) {
        return a.x().compareTo(b.x())==0 && a.y().compareTo(b.y())==0 && a.z().compareTo(b.z())==0;
    }
}
