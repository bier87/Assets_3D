package com.assets3d.asset;

import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.LocalDateTime;

@Entity
@Table(name = "ASSET")
public class Asset {
    @Id
    @GeneratedValue(strategy = GenerationType.SEQUENCE, generator = "assetSeq")
    @SequenceGenerator(name = "assetSeq", sequenceName = "ASSET_SEQ", allocationSize = 1)
    @Column(name = "ASSET_ID")
    private Long assetId;

    @Column(name = "ASSET_CODE", nullable = false, length = 50)
    private String assetCode;

    @Column(name = "ASSET_NAME", nullable = false, length = 255)
    private String assetName;

    @Column(name = "CREATED_AT", nullable = false, updatable = false)
    private LocalDateTime createdAt;

    @Column(name = "POSITION_X", precision = 15, scale = 5)
    private BigDecimal positionX;
    public BigDecimal getPositionX() { return positionX; }

    @Column(name = "POSITION_Y", precision = 15, scale = 5)
    private BigDecimal positionY;
    public BigDecimal getPositionY() { return positionY; }

    @Column(name = "POSITION_Z", precision = 15, scale = 5)
    private BigDecimal positionZ;
    public BigDecimal getPositionZ() { return positionZ; }

    void move(BigDecimal x, BigDecimal y, BigDecimal z) {
        positionX = x;
        positionY = y;
        positionZ = z;
    }

    @Column(name = "ROTATION_Y", nullable = false)
    private int rotationY;
    public int getRotationY() { return rotationY; }
    void turn(int degrees) { rotationY = Math.floorMod(degrees, 360); }

    @Column(name = "ROTATION_X", nullable = false)
    private int rotationX;
    public int getRotationX() { return rotationX; }
    void turnX(int degrees) { rotationX = Math.floorMod(degrees, 360); }

    @Column(name = "ROTATION_Z", nullable = false)
    private int rotationZ;
    public int getRotationZ() { return rotationZ; }
    void turnZ(int degrees) { rotationZ = Math.floorMod(degrees, 360); }

    @Column(name = "IS_LOCKED", nullable = false)
    private int lockFlag;
    @Column(name = "LOCKED_BY")
    private String lockedBy;
    @Column(name = "LOCKED_AT")
    private LocalDateTime lockedAt;

    public boolean isLocked() { return lockFlag == 1; }
    public String getLockedBy() { return lockedBy; }
    public LocalDateTime getLockedAt() { return lockedAt; }

    void changeLock(boolean locked, String actor) {
        if (isLocked() == locked) return;
        lockFlag = locked ? 1 : 0;
        lockedBy = locked ? actor : null;
        lockedAt = locked ? LocalDateTime.now(java.time.ZoneOffset.UTC) : null;
    }

    @Column(name = "PARENT_ASSET_ID")
    private Long parentAssetId;
    public Long getParentAssetId() { return parentAssetId; }
    void assignParent(Long id) { parentAssetId = id; }

    @Column(name = "ROOM_ID", length = 36)
    private String roomId;
    void assignRoom(String room) { roomId = room; }
    public String getRoomId() { return roomId; }

    @Column(name = "MODEL_ID", length = 36, insertable = false, updatable = false)
    private String modelId;
    public String getModelId() { return modelId; }

    protected Asset() {}

    @PrePersist
    void timestamp() {
        createdAt = LocalDateTime.now(java.time.ZoneOffset.UTC)
                .truncatedTo(java.time.temporal.ChronoUnit.MICROS);
    }

    void update(String code, String name) {
        assetCode = code;
        assetName = name;
    }

    public Long getAssetId() { return assetId; }
    public String getAssetCode() { return assetCode; }
    public String getAssetName() { return assetName; }
    public LocalDateTime getCreatedAt() { return createdAt; }
}
