package com.assets3d.catalog;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.*;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/catalog")
public class CatalogController {
    private final JdbcTemplate db;
    private final ModelStore store;
    public CatalogController(JdbcTemplate db, ModelStore store) { this.db = db; this.store = store; }

    public enum Kind {
        models("MODEL_3D"), categories("MODEL_CATEGORY");
        final String table;
        Kind(String table) { this.table = table; }
    }
    public record Entry(String id, String code, String name, String categoryId,
                        String fileName, long fileBytes, java.math.BigDecimal scale) {}
    public record Input(@NotBlank @Size(max=40) String code, @NotBlank @Size(max=150) String name,
                        @Size(max=36) String categoryId) {}

    @GetMapping
    public Map<String,List<Entry>> list() {
        Map<String,List<Entry>> data = new LinkedHashMap<>();
        for (Kind k : Kind.values()) {
            String fields = k==Kind.models ? ", CATEGORY_ID, FILE_NAME, FILE_BYTES, MODEL_SCALE" : "";
            data.put(k.name(), db.query("SELECT ENTRY_ID, ENTRY_CODE, ENTRY_NAME"+fields+
                " FROM "+k.table+" ORDER BY ENTRY_CODE", (r,n) -> new Entry(
                r.getString(1), r.getString(2), r.getString(3), k==Kind.models ? r.getString(4) : null,
                k==Kind.models ? r.getString(5) : null, k==Kind.models ? r.getLong(6) : 0,
                k==Kind.models ? r.getBigDecimal(7) : null)));
        }
        return data;
    }

    @PostMapping("/{kind}")
    @ResponseStatus(HttpStatus.CREATED)
    public Entry create(@PathVariable Kind kind, @Valid @RequestBody Input input) {
        return write(kind, UUID.randomUUID().toString(), input, true);
    }

    @PutMapping("/{kind}/{id}")
    public Entry edit(@PathVariable Kind kind, @PathVariable String id, @Valid @RequestBody Input input) {
        return write(kind,id,input,false);
    }

    private Entry write(Kind k, String id, Input input, boolean create) {
        boolean model = k==Kind.models;
        String code = input.code().strip().toUpperCase(Locale.ROOT);
        String name = input.name().strip();
        if (code.length()>40 || (model && (input.categoryId()==null || input.categoryId().isBlank())))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        String sql = create
            ? "INSERT INTO "+k.table+" (ENTRY_CODE,ENTRY_NAME,"+(model?"CATEGORY_ID,":"")+"ENTRY_ID) VALUES ("+(model?"?,?,?,?":"?,?,?")+")"
            : "UPDATE "+k.table+" SET ENTRY_CODE=?, ENTRY_NAME=?"+(model?", CATEGORY_ID=?":"")+" WHERE ENTRY_ID=?";
        Object[] args = model ? new Object[]{code,name,input.categoryId(),id} : new Object[]{code,name,id};
        if (db.update(sql,args)==0) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        if (model) return db.queryForObject("SELECT FILE_NAME, FILE_BYTES, MODEL_SCALE FROM MODEL_3D WHERE ENTRY_ID=?",
            (r,n)->new Entry(id,code,name,input.categoryId(),r.getString(1),r.getLong(2),r.getBigDecimal(3)),id);
        return new Entry(id,code,name,null,null,0,null);
    }

    @DeleteMapping("/{kind}/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @org.springframework.transaction.annotation.Transactional
    public void remove(@PathVariable Kind kind, @PathVariable String id) {
        if(kind==Kind.models) store.retire(store.key(id,true));
        if(db.update("DELETE FROM "+kind.table+" WHERE ENTRY_ID=?",id)==0)
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    }

    @ExceptionHandler(DataIntegrityViolationException.class)
    public ResponseEntity<Void> conflict() { return ResponseEntity.status(HttpStatus.CONFLICT).build(); }
}
