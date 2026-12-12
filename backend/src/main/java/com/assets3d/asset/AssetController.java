package com.assets3d.asset;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.net.URI;
import java.math.BigDecimal;
import java.util.List;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.*;
import org.springframework.http.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/assets")
public class AssetController {
    private final AssetRepository assets;

    private final boolean floorLayout;
    private final org.springframework.jdbc.core.JdbcTemplate db;

    public AssetController(AssetRepository assets, org.springframework.jdbc.core.JdbcTemplate db,
                           @org.springframework.beans.factory.annotation.Value("${assets.floor-layout:false}") boolean floorLayout) {
        this.db = db;
        this.floorLayout = floorLayout;
        this.assets = assets;
    }

    public record Input(@NotBlank @Size(max = 50) String assetCode,
                        @NotBlank @Size(max = 255) String assetName) {}
    public record Results(List<Asset> items, long total, int page, int size) {}

    @GetMapping
    public Results list(@RequestParam(defaultValue = "") @Size(max = 255) String q,
                        @RequestParam(defaultValue = "0") @Min(0) @Max(10000000) int page,
                        @RequestParam(defaultValue = "20") @Min(1) @Max(100) int size) {
        var request = PageRequest.of(page, size, Sort.by("assetId"));
        String term = q.strip();
        var result = term.isEmpty() ? assets.findAll(request)
                : assets.findByAssetCodeContainingIgnoreCaseOrAssetNameContainingIgnoreCase(
                        term, term, request);
        return new Results(result.getContent(), result.getTotalElements(), page, size);
    }

    @GetMapping("/rooms/{roomId}")
    public List<Asset> inRoom(@PathVariable String roomId) {
        return assets.findByRoomIdOrderByAssetId(roomId);
    }

    @GetMapping("/available")
    public Results available(@RequestParam(defaultValue="") @Size(max=255) String q,
                             @RequestParam(defaultValue="0") @Min(0) @Max(10000000) int page) {
        if (floorLayout) {
            var result = assets.availableOnFloor(q.isBlank()?1:0,q.strip(),PageRequest.of(page,10));
            return new Results(result.getContent(),result.getTotalElements(),page,10);
        }
        var result = assets.available(q.isBlank()?1:0,q.strip(), PageRequest.of(page,10,Sort.by("assetId")));
        return new Results(result.getContent(),result.getTotalElements(),page,10);
    }

    private void requireRoomLayout() {
        if (floorLayout) throw new ResponseStatusException(HttpStatus.CONFLICT,"Use the floor placement API");
    }

    private Asset independent(long id) {
        requireRoomLayout();
        Asset a=forUpdate(id);
        if(a.isLocked()) throw new ResponseStatusException(HttpStatus.LOCKED);
        if(a.getParentAssetId()!=null || assets.existsByParentAssetId(id))
            throw new ResponseStatusException(HttpStatus.CONFLICT,"Detach related assets first");
        return a;
    }

    @PutMapping("/{id}/rooms/{roomId}")
    @Transactional
    public Asset addToRoom(@PathVariable long id, @PathVariable @Size(max=36) String roomId,
                           @Valid @RequestBody Position position) {
        Asset a=independent(id);
        if(a.getRoomId()!=null) throw new ResponseStatusException(HttpStatus.CONFLICT);
        a.assignRoom(roomId);
        applyPosition(a,position);
        return assets.saveAndFlush(a);
    }

    @PutMapping("/{id}/rooms/{source}/transfer/{destination}")
    @Transactional
    public Asset transfer(@PathVariable long id, @PathVariable String source,
                          @PathVariable @Size(max=36) String destination,
                          @Valid @RequestBody Position position) {
        Asset asset=independent(id);
        if(!source.equals(asset.getRoomId()) || source.equals(destination))
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        asset.assignRoom(destination);
        applyPosition(asset,position);
        return assets.saveAndFlush(asset);
    }

    @DeleteMapping("/{id}/rooms/{roomId}")
    @Transactional
    public Asset removeFromRoom(@PathVariable long id,@PathVariable String roomId) {
        Asset a=independent(id);
        if(!roomId.equals(a.getRoomId())) throw new ResponseStatusException(HttpStatus.CONFLICT);
        a.assignRoom(null);
        a.move(null,null,null);
        return a;
    }

    @GetMapping("/{id}")
    public Asset get(@PathVariable long id) {
        return assets.findById(id).orElseThrow(() ->
                new ResponseStatusException(HttpStatus.NOT_FOUND, "Asset not found"));
    }

    @PostMapping
    public ResponseEntity<Asset> create(@Valid @RequestBody Input input) {
        Asset asset = save(new Asset(), input);
        return ResponseEntity.created(URI.create("/api/assets/" + asset.getAssetId())).body(asset);
    }

    @PutMapping("/{id}")
    @Transactional
    public Asset replace(@PathVariable long id, @Valid @RequestBody Input input) {
        return save(forUpdate(id), input);
    }

    private Asset save(Asset asset, Input input) {
        asset.update(input.assetCode().strip(), input.assetName().strip());
        return assets.saveAndFlush(asset);
    }

    private Asset forUpdate(long id) {
        return assets.findByAssetId(id).orElseThrow(() ->
                new ResponseStatusException(HttpStatus.NOT_FOUND, "Asset not found"));
    }

    public record LockInput(@NotNull Boolean locked) {}

    @PutMapping("/{id}/lock")
    @Transactional
    public Asset changeLock(@PathVariable long id, @Valid @RequestBody LockInput input,
                            java.security.Principal principal) {
        Asset asset = forUpdate(id);
        asset.changeLock(input.locked(), principal == null ? null : principal.getName());
        return asset;
    }

    public record ParentInput(@NotNull @Positive Long parentAssetId) {}

    @PutMapping("/{id}/parent")
    @Transactional
    public Asset assignParent(@PathVariable long id, @Valid @RequestBody ParentInput input) {
        return updateParent(id, input.parentAssetId());
    }

    @DeleteMapping("/{id}/parent")
    @Transactional
    public Asset detachParent(@PathVariable long id) {
        return updateParent(id, null);
    }

    private String placementFloor(long id) {
        return db.queryForList("SELECT building_floor_id FROM asset_placement WHERE asset_id=?",String.class,id)
                .stream().findFirst().orElse(null);
    }

    private Asset updateParent(long id, Long parentId) {
        Asset child = forUpdate(id);
        if (child.isLocked()) throw new ResponseStatusException(HttpStatus.LOCKED);
        var visited = new java.util.HashSet<Long>();
        visited.add(id);
        // Hold ancestor locks until commit so concurrent edits cannot introduce a cycle.
        for (Long next = parentId; next != null; ) {
            if (!visited.add(next)) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Circular parent link");
            }
            Asset ancestor=forUpdate(next);
            if (floorLayout && !java.util.Objects.equals(placementFloor(id),placementFloor(next)))
                throw new ResponseStatusException(HttpStatus.CONFLICT,"Different floors");
            if(!floorLayout && !java.util.Objects.equals(child.getRoomId(),ancestor.getRoomId()))
                throw new ResponseStatusException(HttpStatus.CONFLICT,"Different rooms");
            next = ancestor.getParentAssetId();
        }
        child.assignParent(parentId);
        return child;
    }

    public record Position(
            @NotNull @Digits(integer=10, fraction=5) BigDecimal x,
            @NotNull @Digits(integer=10, fraction=5) BigDecimal y,
            @NotNull @Digits(integer=10, fraction=5) BigDecimal z,
            @Min(0) @Max(360) Integer rotationY,
            @Min(0) @Max(360) Integer rotationX,
            @Min(0) @Max(360) Integer rotationZ) {}

    @PutMapping("/{id}/position")
    @Transactional
    public Asset move(@PathVariable long id, @Valid @RequestBody Position position) {
        requireRoomLayout();
        Asset asset = forUpdate(id);
        if (asset.isLocked()) {
            throw new ResponseStatusException(HttpStatus.LOCKED, "Position locked");
        }
        return applyPosition(asset,position);
    }

    private Asset applyPosition(Asset asset, Position position) {
        if (position.rotationY() != null) asset.turn(position.rotationY());
        if (position.rotationX() != null) asset.turnX(position.rotationX());
        if (position.rotationZ() != null) asset.turnZ(position.rotationZ());
        asset.move(position.x(), position.y(), position.z());
        return asset;
    }

    public record Placement(@NotNull @Positive Long id, @Valid @NotNull Position position) {}
    public record Layout(@NotEmpty @Size(max=100) List<@NotNull @Valid Placement> updates) {}

    @PutMapping({"/positions", "/layout/positions"})
    @Transactional
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void moveTogether(@Valid @RequestBody Layout layout) {
        var seen = new java.util.HashSet<Long>();
        for (Placement item : layout.updates().stream().sorted(java.util.Comparator.comparingLong(Placement::id)).toList()) {
            if (!seen.add(item.id())) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Duplicate asset");
            }
            move(item.id(), item.position());
        }
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    public void delete(@PathVariable long id) {
        Asset asset = forUpdate(id);
        if (assets.existsByParentAssetId(id)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Detach children before deleting");
        }
        if (db.queryForObject("SELECT COUNT(*) FROM asset_movement WHERE asset_id=?",Long.class,id)>0)
            throw new ResponseStatusException(HttpStatus.CONFLICT,"Asset has movement history");
        assets.delete(asset);
    }

    @ExceptionHandler(DataIntegrityViolationException.class)
    public ProblemDetail conflict(DataIntegrityViolationException error) {
        return ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT,
                "Asset data conflicts with a database constraint. Check the asset code.");
    }
}
