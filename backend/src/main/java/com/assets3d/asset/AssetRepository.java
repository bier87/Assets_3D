package com.assets3d.asset;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

interface AssetRepository extends JpaRepository<Asset, Long> {
    @org.springframework.data.jpa.repository.Lock(jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
    java.util.Optional<Asset> findByAssetId(Long assetId);

    java.util.List<Asset> findByRoomIdOrderByAssetId(String roomId);

    @org.springframework.data.jpa.repository.Query("""
        select a from Asset a where a.roomId is null and a.lockFlag=0 and a.parentAssetId is null
        and not exists (select c.assetId from Asset c where c.parentAssetId=a.assetId)
        and (:allRows=1 or locate(lower(:term),lower(a.assetCode))>0 or locate(lower(:term),lower(a.assetName))>0)
        """)
    Page<Asset> available(@org.springframework.data.repository.query.Param("allRows") int allRows, @org.springframework.data.repository.query.Param("term") String term, Pageable page);

    String UNPLACED = """
        FROM asset a WHERE a.is_locked=0
        AND NOT EXISTS (SELECT 1 FROM asset_placement p WHERE p.asset_id=a.asset_id)
        AND (:allRows=1 OR lower(a.asset_code) LIKE concat(concat('%',lower(:term)),'%')
        OR lower(a.asset_name) LIKE concat(concat('%',lower(:term)),'%'))
        """;

    @org.springframework.data.jpa.repository.Query(nativeQuery=true,
        value="SELECT a.* " + UNPLACED + " ORDER BY a.asset_id",countQuery="SELECT count(*) " + UNPLACED)
    Page<Asset> availableOnFloor(@org.springframework.data.repository.query.Param("allRows") int allRows,
            @org.springframework.data.repository.query.Param("term") String term, Pageable pageable);

    boolean existsByParentAssetId(Long id);

    Page<Asset> findByAssetCodeContainingIgnoreCaseOrAssetNameContainingIgnoreCase(
            String code, String name, Pageable pageable);
}
