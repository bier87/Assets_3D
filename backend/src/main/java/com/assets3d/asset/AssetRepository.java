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

    boolean existsByParentAssetId(Long id);

    Page<Asset> findByAssetCodeContainingIgnoreCaseOrAssetNameContainingIgnoreCase(
            String code, String name, Pageable pageable);
}
